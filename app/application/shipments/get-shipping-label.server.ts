/**
 * Use case: the merchant wants to print the shipping label of a shipment.
 *
 * Tassi generates the label once a carrier accepted the shipment. Its PDF link expires
 * after 2 hours, so it is fetched each time the page opens and never stored.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";
import { createLogger } from "../../infrastructure/logging/logger.server";
import type { TassiShipment } from "@prisma/client";
import { findShopShipment } from "../../infrastructure/persistence/shipment.repository.server";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { endedBeforePickup } from "./shipment-retry";

export type ShippingLabelResult =
  | { status: "ready"; orderName: string; downloadUrl: string }
  /** No printable label yet: the carrier has not accepted the shipment. */
  | { status: "not_ready"; orderName: string }
  /** The shipment cannot have a label (failed, cancelled, never sent to Tassi). */
  | { status: "unavailable"; orderName: string; reason: string }
  | { status: "unreachable"; orderName: string }
  | { status: "not_found" };

const logger = createLogger("shipping-label");

/** Only a shipment that exists on Tassi and is still active can have a label. */
export function canHaveLabel<T extends Pick<TassiShipment, "status" | "tassiShipmentId">>(
  shipment: T,
): shipment is T & { tassiShipmentId: number } {
  return shipment.status === "confirmed" && shipment.tassiShipmentId !== null;
}

export async function getShippingLabel(
  shop: string,
  shipmentId: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<ShippingLabelResult> {
  const shipment = Number.isInteger(shipmentId) ? await findShopShipment(shop, shipmentId) : null;
  if (!shipment) return { status: "not_found" };

  const { orderName } = shipment;
  if (!canHaveLabel(shipment)) {
    return { status: "unavailable", orderName, reason: unavailableReason(shipment.status, locale) };
  }
  if (endedBeforePickup(shipment)) {
    return {
      status: "unavailable",
      orderName,
      reason: t(locale, "label.reason.ended"),
    };
  }

  try {
    const { client } = await tassiContextForShop(shop);
    const label = await client.labels.latest(shipment.tassiShipmentId);

    return label?.download_url
      ? { status: "ready", orderName, downloadUrl: label.download_url }
      : { status: "not_ready", orderName };
  } catch (error) {
    if (!isTemporaryTassiFailure(error)) throw error;
    logger.warn(`${shop}: ${orderName}: Tassi unreachable:`, error);
    return { status: "unreachable", orderName };
  }
}

function unavailableReason(status: string, locale: Locale): string {
  if (status === "cancelled") return t(locale, "label.reason.cancelled");
  if (status === "failed") return t(locale, "label.reason.failed");
  if (status === "pending") return t(locale, "label.reason.pending");

  return t(locale, "label.reason.unknown");
}
