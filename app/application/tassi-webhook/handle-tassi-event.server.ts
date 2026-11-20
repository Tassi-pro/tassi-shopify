/**
 * Use case: Tassi sends an event for a shop (a package changed status).
 *
 * 1. Signature check, with the shop's webhook secret.
 * 2. Duplicates are ignored.
 * 3. The shipment status is updated, then mirrored in the Shopify order.
 * 4. The event is marked as handled.
 */
import { isNewerStatus } from "../../domain/package-status";
import { createLogger } from "../../infrastructure/logging/logger.server";
import { findShipmentByTassiId, recordTassiStatus } from "../../infrastructure/persistence/shipment.repository.server";
import { findShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import { isEventHandled, markEventHandled } from "../../infrastructure/persistence/webhook-event.repository.server";
import { TassiSignatureError } from "../../infrastructure/tassi/errors";
import { constructTassiEvent, type TassiEvent } from "../../infrastructure/tassi/webhook-signature.server";
import { syncShopifyFulfillment } from "../fulfillment/sync-shopify-fulfillment.server";
import { packageUpdateFromEvent, type PackageUpdate } from "./package-update.mapper";

/**
 * - handled: processed or ignored (duplicate, ping, unknown package).
 * - unknown_shop: no webhook registered for this shop.
 * - invalid_signature: the request does not come from Tassi.
 * - retry_later: Shopify could not be updated; the event is not marked handled, so Tassi resends it.
 */
export type TassiEventOutcome = "handled" | "unknown_shop" | "invalid_signature" | "retry_later";

export interface TassiDelivery {
  shop: string;
  /** RAW body, before any JSON.parse: the signature covers it. */
  payload: string;
  signatureHeader: string | null;
}

const logger = createLogger("tassi-webhook");

export async function handleTassiEvent({ shop, payload, signatureHeader }: TassiDelivery): Promise<TassiEventOutcome> {
  const { tassiWebhook } = await findShopSettings(shop);
  if (!tassiWebhook) return "unknown_shop";

  let event: TassiEvent;
  try {
    event = constructTassiEvent(payload, signatureHeader, tassiWebhook.secret);
  } catch (error) {
    if (!(error instanceof TassiSignatureError)) throw error;
    logger.warn(`${shop} : signature refusée : ${error.message}`);
    return "invalid_signature";
  }

  if (event.type === "ping") {
    logger.info(`${shop} : ping reçu (événement ${event.id})`);
    return "handled";
  }
  if (await isEventHandled(shop, event.id)) return "handled";

  const update = packageUpdateFromEvent(event);
  if (update && !(await applyPackageUpdate(shop, update))) return "retry_later";

  await markEventHandled(shop, event.id, event.type);

  return "handled";
}

/** Returns false when Shopify could not be updated. */
async function applyPackageUpdate(shop: string, update: PackageUpdate): Promise<boolean> {
  const shipment = await findShipmentByTassiId(shop, update.tassiShipmentId);
  if (!shipment) {
    logger.info(`${shop} : colis ${update.tassiShipmentId} inconnu de l'app, ignoré`);
    return true;
  }
  if (!isNewerStatus(update.happenedAt, shipment.tassiStatusAt)) return true;

  const updated = await recordTassiStatus(shipment.id, update);
  logger.info(`${shop} : ${shipment.orderName} → ${update.status}`);

  try {
    await syncShopifyFulfillment(shop, updated, update.status, update.happenedAt);
    return true;
  } catch (error) {
    logger.warn(
      `${shop} : ${shipment.orderName} : échec de la mise à jour Shopify, Tassi renverra l'événement :`,
      error,
    );
    return false;
  }
}
