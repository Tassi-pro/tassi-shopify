/**
 * Use case: the merchant retries a shipment.
 *
 * Two cases:
 * - Tassi refused it at creation: the merchant fixed the order (address, phone, HS code…).
 * - Tassi ended it before any pickup (the carrier refused the route…): a new shipment is
 *   needed. The old one is cancelled first, so its funds are not held twice.
 *
 * The order is read again from Shopify, so the fixes are taken into account, then shipped
 * like a newly paid order, with new idempotency keys.
 */
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import {
  findShopShipment,
  startNewAttempt,
  startOverWithNewShipment,
  type ShipmentRow,
} from "../../infrastructure/persistence/shipment.repository.server";
import { fetchOrder } from "../../infrastructure/shopify/order.gateway.server";
import { findHsCodes } from "../../infrastructure/shopify/product-customs.gateway.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { idempotencyKeyForOrder } from "../../infrastructure/tassi/idempotency";
import { endedBeforePickup, isRetryable } from "../shipments/shipment-retry";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { shipPaidOrder, type ShipPaidOrderOutcome } from "./ship-paid-order.server";

export type RetryShipmentResult = { ok: boolean; message: string };

const OUTCOME_RESULTS: Record<ShipPaidOrderOutcome, RetryShipmentResult> = {
  shipped: { ok: true, message: "L'expédition est créée et confirmée chez Tassi." },
  already_shipped: { ok: true, message: "Cette commande est déjà expédiée avec Tassi." },
  rejected: { ok: false, message: "Tassi refuse encore l'expédition : la raison est indiquée sous la commande." },
  retry_later: { ok: false, message: "Tassi est indisponible pour le moment. Réessayez dans quelques minutes." },
  cancelled: { ok: false, message: "La commande a été annulée dans Shopify : rien n'a été expédié." },
  not_tassi: { ok: false, message: "La commande n'utilise plus un mode de livraison Tassi." },
};

const UNAVAILABLE: RetryShipmentResult = OUTCOME_RESULTS.retry_later;

const logger = createLogger("orders/retry");

export async function retryShipment(
  admin: ShopifyAdmin,
  shop: string,
  shipmentId: number,
): Promise<RetryShipmentResult> {
  const shipment = Number.isInteger(shipmentId) ? await findShopShipment(shop, shipmentId) : null;
  if (!shipment) return { ok: false, message: "Expédition introuvable." };
  if (!isRetryable(shipment)) return { ok: false, message: "Cette expédition n'est pas à relancer." };

  const order = await fetchOrder(admin, shipment.shopifyOrderId);
  if (!order) return { ok: false, message: "La commande n'existe plus dans Shopify." };

  if (endedBeforePickup(shipment)) {
    const released = await releaseEndedShipment(shop, shipment);
    if (!released) return UNAVAILABLE;
    await startOverWithNewShipment(shipment.id);
  } else {
    await startNewAttempt(shipment.id);
  }

  const outcome = await shipPaidOrder(shop, order, (variantIds) => findHsCodes(admin, variantIds));
  return OUTCOME_RESULTS[outcome];
}

/**
 * Cancels the ended shipment on Tassi so its funds are released before a new one is paid.
 * A refusal means there is nothing left to cancel; only a transient failure stops the retry.
 */
async function releaseEndedShipment(shop: string, shipment: ShipmentRow): Promise<boolean> {
  if (shipment.tassiStatus === "cancelled" || shipment.tassiShipmentId === null) return true;

  try {
    const { client } = await tassiContextForShop(shop);
    await client.cancelShipment(shipment.tassiShipmentId, {
      reason: "Refusée par le transporteur, remplacée par une nouvelle expédition",
      idempotencyKey: idempotencyKeyForOrder(shipment.shopifyOrderId, "release", shipment.attempt),
    });
    return true;
  } catch (error) {
    if (isTemporaryTassiFailure(error)) return false;

    logger.info(
      `${shop} : ${shipment.orderName} : annulation de l'expédition Tassi ${shipment.tassiShipmentId} refusée ` +
        `(${errorMessage(error)}), une nouvelle expédition est créée quand même`,
    );
    return true;
  }
}
