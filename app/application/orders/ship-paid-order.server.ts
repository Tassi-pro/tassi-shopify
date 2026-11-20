/**
 * Use case: a Shopify order has been paid → create and confirm its Tassi shipment.
 *
 * Shopify may deliver the same event several times, and retries it when the app
 * answers with an error. Idempotency keys guarantee no duplicate is ever created.
 */
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import {
  findShipment,
  recordShipment,
  type OrderRef,
} from "../../infrastructure/persistence/shipment.repository.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { idempotencyKeyForOrder } from "../../infrastructure/tassi/idempotency";
import { findOption } from "../../infrastructure/tassi/types";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { orderToShipmentParams, tassiOptionFromOrder } from "./order-shipment.mapper";

/** Shopify waits about 5 s for a webhook answer: one quick retry at most. */
const WEBHOOK_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 1 };

/**
 * - not_tassi / already_shipped: nothing to do.
 * - shipped: the shipment is confirmed.
 * - rejected: definitive failure, recorded for the merchant.
 * - retry_later: transient failure (network, Tassi unavailable): Shopify should resend the event.
 */
export type ShipPaidOrderOutcome = "not_tassi" | "already_shipped" | "shipped" | "rejected" | "retry_later";

const logger = createLogger("orders/paid");

export async function shipPaidOrder(shop: string, order: ShopifyOrder): Promise<ShipPaidOrderOutcome> {
  const optionType = tassiOptionFromOrder(order);
  if (!optionType) return "not_tassi";

  const ref: OrderRef = { shop, shopifyOrderId: String(order.id), orderName: order.name, optionType };

  const existing = await findShipment(shop, ref.shopifyOrderId);
  if (existing?.status === "confirmed") {
    logger.info(`${shop} : ${order.name} déjà expédiée (Tassi ${existing.tassiShipmentId}), ignorée`);
    return "already_shipped";
  }

  try {
    return await createAndConfirmShipment(ref, order);
  } catch (error) {
    const message = errorMessage(error);
    const temporary = isTemporaryTassiFailure(error);

    await recordShipment(ref, { status: "failed", error: message });
    logger.warn(`${shop} : ${order.name} : échec ${temporary ? "passager" : "définitif"} : ${message}`);

    return temporary ? "retry_later" : "rejected";
  }
}

async function createAndConfirmShipment(ref: OrderRef, order: ShopifyOrder): Promise<ShipPaidOrderOutcome> {
  const { shop, shopifyOrderId, optionType } = ref;
  const { client, pickupPointId } = await tassiContextForShop(shop, WEBHOOK_TUNING);

  const mapped = orderToShipmentParams(order, pickupPointId);
  if ("problems" in mapped) {
    return reject(ref, { error: mapped.problems.join(" ") }, `non expédiée : ${mapped.problems.join(" ")}`);
  }

  const created = await client.createShipment(mapped.params, {
    idempotencyKey: idempotencyKeyForOrder(shopifyOrderId, "create"),
  });

  // The customer paid for this option at checkout: confirm that one, never another.
  const option = findOption(created, optionType);
  if (!option) {
    const error = `L'option ${optionType} n'est plus proposée par Tassi pour cette adresse.`;
    return reject(ref, { error, tassiShipmentId: created.shipment.id }, error);
  }
  await client.confirmShipment(option.route.id, idempotencyKeyForOrder(shopifyOrderId, "confirm"));

  await recordShipment(ref, {
    status: "confirmed",
    tassiShipmentId: created.shipment.id,
    trackingNumber: created.shipment.tracking_number,
    error: null,
  });
  logger.info(`${shop} : ${order.name} → expédition Tassi ${created.shipment.id} confirmée (${optionType})`);

  return "shipped";
}

async function reject(
  ref: OrderRef,
  details: { error: string; tassiShipmentId?: number },
  logMessage: string,
): Promise<ShipPaidOrderOutcome> {
  await recordShipment(ref, { status: "failed", ...details });
  logger.warn(`${ref.shop} : ${ref.orderName} : ${logMessage}`);

  return "rejected";
}
