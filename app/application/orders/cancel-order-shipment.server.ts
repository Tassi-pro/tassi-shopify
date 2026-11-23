/**
 * Use case: a Shopify order was cancelled → cancel its Tassi shipment.
 *
 * Cancelling releases the funds held on the wallet, but Tassi only accepts it while
 * the parcel has not left. Shopify may deliver the event several times: the idempotency
 * key makes Tassi answer the same way each time.
 */
import { isShipped } from "../../domain/package-status";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import {
  findShipment,
  recordShipmentCancelled,
  recordShipmentError,
  type ShipmentRow,
} from "../../infrastructure/persistence/shipment.repository.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { idempotencyKeyForOrder } from "../../infrastructure/tassi/idempotency";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { SHOPIFY_WEBHOOK_TUNING } from "./webhook-tuning";

const CANCEL_REASON = "Commande annulée dans Shopify";

const ALREADY_GONE_MESSAGE =
  "La commande a été annulée dans Shopify, mais le colis est déjà parti : l'expédition Tassi n'a pas été annulée.";

/**
 * - nothing_to_cancel: no Tassi shipment, it failed, or it is already cancelled.
 * - cancelled: Tassi cancelled the shipment and released the funds.
 * - already_gone: the parcel has left; the merchant is warned on the Shipments page.
 * - rejected: Tassi refused the cancellation; the reason is shown to the merchant.
 * - retry_later: transient failure: Shopify should resend the event.
 */
export type CancelOrderShipmentOutcome =
  "nothing_to_cancel" | "cancelled" | "already_gone" | "rejected" | "retry_later";

const logger = createLogger("orders/cancelled");

export async function cancelOrderShipment(shop: string, order: ShopifyOrder): Promise<CancelOrderShipmentOutcome> {
  const shipment = await findShipment(shop, String(order.id));
  if (!shipment || shipment.status !== "confirmed" || shipment.tassiShipmentId === null) {
    return "nothing_to_cancel";
  }

  if (shipment.tassiStatus === "cancelled") {
    await recordShipmentCancelled(shipment.id);
    return "cancelled";
  }
  if (shipment.tassiStatus && isShipped(shipment.tassiStatus)) {
    await recordShipmentError(shipment.id, ALREADY_GONE_MESSAGE);
    logger.warn(`${shop} : ${order.name} annulée, mais le colis est déjà parti (${shipment.tassiStatus})`);
    return "already_gone";
  }

  try {
    await cancelOnTassi(shop, shipment, shipment.tassiShipmentId);
  } catch (error) {
    if (isTemporaryTassiFailure(error)) {
      logger.warn(`${shop} : ${order.name} : échec passager de l'annulation, Shopify renverra l'événement :`, error);
      return "retry_later";
    }

    const message = `Tassi a refusé l'annulation : ${errorMessage(error)}`;
    await recordShipmentError(shipment.id, message);
    logger.warn(`${shop} : ${order.name} : ${message}`);
    return "rejected";
  }

  await recordShipmentCancelled(shipment.id);
  logger.info(`${shop} : ${order.name} → expédition Tassi ${shipment.tassiShipmentId} annulée, fonds libérés`);

  return "cancelled";
}

async function cancelOnTassi(shop: string, shipment: ShipmentRow, tassiShipmentId: number): Promise<void> {
  const { client } = await tassiContextForShop(shop, SHOPIFY_WEBHOOK_TUNING);

  await client.cancelShipment(tassiShipmentId, {
    reason: CANCEL_REASON,
    idempotencyKey: idempotencyKeyForOrder(shipment.shopifyOrderId, "cancel", shipment.attempt),
  });
}
