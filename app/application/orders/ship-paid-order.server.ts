/**
 * Use case: a Shopify order has been paid → create and confirm its Tassi shipment.
 *
 * The same order may be attempted several times (queue retries, merchant retry).
 * Idempotency keys guarantee no duplicate is ever created.
 * A merchant retry (after fixing the order) starts a new attempt, with new keys.
 */
import { IdempotencyKey, Shipments, type CreateShipmentParams, type TassiClient } from "@tassi/node";

import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import {
  findShipment,
  recordShipment,
  recordShipmentFailure,
  recordShipmentRetrying,
  type OrderRef,
} from "../../infrastructure/persistence/shipment.repository.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import {
  orderToShipmentParams,
  productsWithoutHsCode,
  shippedVariantIds,
  tassiOptionFromOrder,
} from "./order-shipment.mapper";

/**
 * - not_tassi / already_shipped / cancelled: nothing to do.
 * - shipped: the shipment is confirmed.
 * - rejected: definitive failure, recorded for the merchant.
 * - retry_later: transient failure (network, Tassi unavailable): recorded as pending, the queue tries again.
 */
export type ShipPaidOrderOutcome =
  "not_tassi" | "already_shipped" | "cancelled" | "shipped" | "rejected" | "retry_later";

/** Reads the HS code of product variants in Shopify. */
export type HsCodeLookup = (variantIds: string[]) => Promise<Map<string, string>>;

const logger = createLogger("orders/paid");

export async function shipPaidOrder(
  shop: string,
  order: ShopifyOrder,
  findHsCodes: HsCodeLookup,
  tuning: TassiClientTuning,
): Promise<ShipPaidOrderOutcome> {
  const optionType = tassiOptionFromOrder(order);
  if (!optionType) return "not_tassi";

  const ref: OrderRef = { shop, shopifyOrderId: String(order.id), orderName: order.name, optionType };

  const existing = await findShipment(shop, ref.shopifyOrderId);
  if (existing?.status === "confirmed" || existing?.status === "cancelled") {
    logger.info(
      `${shop}: ${order.name} already handled (Tassi ${existing.tassiShipmentId}, ${existing.status}), ignored`,
    );
    return existing.status === "cancelled" ? "cancelled" : "already_shipped";
  }

  // An order cancelled in the meantime: shipping it would hold funds for nothing.
  if (order.cancelled_at) {
    await recordShipment(ref, { status: "cancelled", error: null });
    logger.info(`${shop}: ${order.name} cancelled, no shipment created`);
    return "cancelled";
  }

  try {
    return await createAndConfirmShipment(ref, order, existing?.attempt ?? 1, findHsCodes, tuning);
  } catch (error) {
    const message = errorMessage(error);
    const temporary = isTemporaryTassiFailure(error);

    logger.warn(`${shop}: ${order.name}: ${temporary ? "temporary" : "permanent"} failure: ${message}`);

    if (temporary) {
      await recordShipmentRetrying(ref, { error: message });
      return "retry_later";
    }
    await recordShipmentFailure(ref, { error: message });

    return "rejected";
  }
}

/** number: the creation attempt, part of the idempotency keys. */
async function createAndConfirmShipment(
  ref: OrderRef,
  order: ShopifyOrder,
  number: number,
  findHsCodes: HsCodeLookup,
  tuning: TassiClientTuning,
): Promise<ShipPaidOrderOutcome> {
  const { shop, shopifyOrderId, optionType } = ref;
  const { client, pickupPointId } = await tassiContextForShop(shop, tuning);

  const hsCodes = await loadHsCodes(ref, order, findHsCodes);
  const mapped = orderToShipmentParams(order, pickupPointId, hsCodes);
  if ("problems" in mapped) {
    return reject(ref, { error: mapped.problems.join(" ") });
  }

  const missingHsCodes = productsWithoutHsCode(order, hsCodes);
  if (missingHsCodes.length > 0 && (await isInternational(client, pickupPointId, mapped.params))) {
    const error =
      `International shipment: the HS code (customs code) is missing for ${missingHsCodes.join(", ")}. ` +
      "Enter it in Shopify, on the product page, under Customs information, then retry.";
    return reject(ref, { error });
  }

  const created = await client.shipments.create(mapped.params, {
    idempotencyKey: IdempotencyKey.forOrder(shopifyOrderId, "create", number),
  });

  // The customer paid for this option at checkout: confirm that one, never another.
  const option = Shipments.findOption(created, optionType);
  if (!option) {
    const error = `The ${optionType} option is no longer offered by Tassi for this address.`;
    // Nothing was confirmed: cancel the shipment so a retry does not leave it behind on Tassi.
    const discarded = await discardUnconfirmedShipment(client, ref, created.shipment.id, number);
    return reject(ref, { error, tassiShipmentId: discarded ? null : created.shipment.id });
  }
  await client.shipments.confirm(option.route.id, {
    idempotencyKey: IdempotencyKey.forOrder(shopifyOrderId, "confirm", number),
  });

  await recordShipment(ref, {
    status: "confirmed",
    tassiShipmentId: created.shipment.id,
    trackingNumber: created.shipment.tracking_number,
    error: null,
  });
  logger.info(`${shop}: ${order.name} → Tassi shipment ${created.shipment.id} confirmed (${optionType})`);

  return "shipped";
}

/** A failed lookup must not block the shipment: Tassi only needs HS codes across borders. */
async function loadHsCodes(
  ref: OrderRef,
  order: ShopifyOrder,
  findHsCodes: HsCodeLookup,
): Promise<Map<string, string>> {
  try {
    return await findHsCodes(shippedVariantIds(order));
  } catch (error) {
    logger.warn(`${ref.shop}: ${ref.orderName}: could not read HS codes from Shopify:`, errorMessage(error));
    return new Map();
  }
}

/**
 * Asks Tassi whether the parcel crosses a border (the rates answer says so).
 * When Tassi cannot tell, the shipment goes ahead and Tassi decides.
 */
async function isInternational(
  client: TassiClient,
  pickupPointId: number,
  params: CreateShipmentParams,
): Promise<boolean> {
  const customer = params.customer;
  if (!customer?.country_code) return false;

  try {
    const rates = await client.rates.get({
      pickup_point_id: pickupPointId,
      destination: { country_code: customer.country_code, ...(customer.city ? { city: customer.city } : {}) },
      package: { weight: params.package.weight },
    });
    return rates.international === true;
  } catch {
    return false;
  }
}

/** Returns false when the shipment could not be cancelled (it then stays recorded for the merchant). */
async function discardUnconfirmedShipment(
  client: TassiClient,
  ref: OrderRef,
  tassiShipmentId: number,
  attempt: number,
): Promise<boolean> {
  try {
    await client.shipments.cancel(tassiShipmentId, {
      reason: "Delivery option no longer offered",
      idempotencyKey: IdempotencyKey.forOrder(ref.shopifyOrderId, "discard", attempt),
    });
    return true;
  } catch (error) {
    logger.warn(`${ref.shop}: ${ref.orderName}: Tassi shipment ${tassiShipmentId} not cancelled:`, errorMessage(error));
    return false;
  }
}

async function reject(
  ref: OrderRef,
  details: { error: string; tassiShipmentId?: number | null },
): Promise<ShipPaidOrderOutcome> {
  await recordShipmentFailure(ref, details);
  logger.warn(`${ref.shop}: ${ref.orderName}: not shipped: ${details.error}`);

  return "rejected";
}
