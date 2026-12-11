/**
 * Use case: a Shopify order was cancelled → cancel its Tassi shipment.
 *
 * Cancelling releases the funds held on the wallet, but Tassi only accepts it while
 * the parcel has not left. Shopify may deliver the event several times: the idempotency
 * key makes Tassi answer the same way each time.
 */
import { IdempotencyKey } from "@tassi/node";

import { isShipped } from "../../domain/package-status";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import { removeIdlePaidOrder } from "../../infrastructure/persistence/paid-order-queue.repository.server";
import {
  findShipment,
  recordShipment,
  recordShipmentCancelled,
  recordShipmentError,
} from "../../infrastructure/persistence/shipment.repository.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { tassiOptionFromOrder } from "./order-shipment.mapper";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";

/** Shopify waits about 5 s for a webhook answer: one quick retry at most. */
const CANCEL_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 1 };

const ALREADY_GONE_MESSAGE =
  "The order was cancelled in Shopify, but the parcel has already left: the Tassi shipment was not cancelled.";

/**
 * - nothing_to_cancel: no Tassi shipment, it failed, or it is already cancelled.
 * - cancelled: Tassi cancelled the shipment and released the funds.
 * - already_gone: the parcel has left; the merchant is warned on the Shipments page.
 * - rejected: Tassi refused the cancellation; the reason is shown to the merchant.
 * - retry_later: transient failure: Shopify should resend the event.
 */
type CancelOrderShipmentOutcome = "nothing_to_cancel" | "cancelled" | "already_gone" | "rejected" | "retry_later";

const logger = createLogger("orders/cancelled");

export async function cancelOrderShipment(shop: string, order: ShopifyOrder): Promise<CancelOrderShipmentOutcome> {
  // Still queued: it will not be shipped. Being shipped right now: wait for the shipment, then cancel it.
  const queue = await removeIdlePaidOrder(shop, String(order.id));
  if (queue === "locked") {
    logger.info(`${shop}: ${order.name} cancelled while its shipment is being created, Shopify will resend the event`);
    return "retry_later";
  }

  const shipment = await findShipment(shop, String(order.id));

  // Never shipped (queued, or waiting for a retry): the order ends as cancelled, not failed.
  if (shipment?.status === "pending") await recordShipmentCancelled(shipment.id);
  const optionType = tassiOptionFromOrder(order);
  if (!shipment && queue === "removed" && optionType) {
    const ref = { shop, shopifyOrderId: String(order.id), orderName: order.name, optionType };
    await recordShipment(ref, { status: "cancelled" });
  }

  if (!shipment || shipment.status !== "confirmed" || shipment.tassiShipmentId === null) {
    return "nothing_to_cancel";
  }

  if (shipment.tassiStatus === "cancelled") {
    await recordShipmentCancelled(shipment.id);
    return "cancelled";
  }
  if (shipment.tassiStatus && isShipped(shipment.tassiStatus)) {
    await recordShipmentError(shipment.id, ALREADY_GONE_MESSAGE);
    logger.warn(`${shop}: ${order.name} cancelled, but the parcel has already left (${shipment.tassiStatus})`);
    return "already_gone";
  }

  try {
    const { client } = await tassiContextForShop(shop, CANCEL_TUNING);
    await client.shipments.cancel(shipment.tassiShipmentId, {
      reason: "Order cancelled in Shopify",
      idempotencyKey: IdempotencyKey.forOrder(shipment.shopifyOrderId, "cancel", shipment.attempt),
    });
  } catch (error) {
    if (isTemporaryTassiFailure(error)) {
      logger.warn(`${shop}: ${order.name}: temporary cancellation failure, Shopify will resend the event:`, error);
      return "retry_later";
    }

    const message = `Tassi refused the cancellation: ${errorMessage(error)}`;
    await recordShipmentError(shipment.id, message);
    logger.warn(`${shop}: ${order.name}: ${message}`);
    return "rejected";
  }

  await recordShipmentCancelled(shipment.id);
  logger.info(`${shop}: ${order.name} → Tassi shipment ${shipment.tassiShipmentId} cancelled, funds released`);

  return "cancelled";
}
