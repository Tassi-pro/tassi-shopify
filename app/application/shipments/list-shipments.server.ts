/**
 * Read side of the "Shipments" page: the shop's latest shipments, ready to display,
 * optionally narrowed to one bucket ("in transit", "needs attention"…).
 */
import type { TassiShipment } from "@prisma/client";
import { isAcceptedByCarrier } from "../../domain/package-status";
import { DEFAULT_LOCALE, hasMessage, t, type Locale } from "../../i18n";
import { trackingUrl } from "../../domain/tracking-url";
import { trackingUrlTemplate } from "../../infrastructure/config/env.server";
import {
  countShipmentsByStatus,
  listRecentShipments,
} from "../../infrastructure/persistence/shipment.repository.server";
import { canHaveLabel } from "./get-shipping-label.server";
import { shipmentBadge, type ShipmentBadge } from "./shipment-badge";
import { endedBeforePickup, isRetryable } from "./shipment-retry";
import { SHIPMENT_BUCKETS, type ShipmentBucket } from "./shipment-bucket";
import { shipmentBucket } from "./shipment-bucket.server";

/** Most recent shipments looked at; filtering happens on them. */
const PAGE_SIZE = 250;

/**
 * - printable: a carrier accepted the shipment, Tassi has generated the label.
 * - waiting: active shipment, but no carrier has accepted it yet.
 * - none: failed, cancelled or refused by the carrier: it will never have a label.
 */
export type LabelAvailability = "printable" | "waiting" | "none";

export interface ShipmentView {
  id: number;
  shopifyOrderId: string;
  orderName: string;
  option: string;
  badge: ShipmentBadge;
  trackingNumber: string | null;
  /** Customer tracking page, when TASSI_TRACKING_URL is configured. */
  trackingUrl: string | null;
  /** Why Tassi refused the shipment, or its cancellation. */
  error: string | null;
  label: LabelAvailability;
  /** Tassi or the carrier refused it: the merchant can retry, once the order is fixed if needed. */
  retryable: boolean;
  createdAt: string;
}

export interface ShipmentList {
  shipments: ShipmentView[];
  filter: ShipmentBucket | null;
  /** Number of shipments in each bucket, over all the shop's shipments. */
  counts: Record<ShipmentBucket, number>;
  total: number;
}

/** Only this shop's shipments, most recent first. */
export async function listShipments(
  shop: string,
  filter: ShipmentBucket | null,
  locale: Locale = DEFAULT_LOCALE,
): Promise<ShipmentList> {
  const [rows, statusCounts] = await Promise.all([listRecentShipments(shop, PAGE_SIZE), countShipmentsByStatus(shop)]);

  const counts = Object.fromEntries(SHIPMENT_BUCKETS.map((bucket) => [bucket, 0])) as Record<ShipmentBucket, number>;
  for (const { count, ...shipment } of statusCounts) counts[shipmentBucket(shipment)] += count;

  return {
    shipments: rows.filter((row) => !filter || shipmentBucket(row) === filter).map((row) => toView(row, locale)),
    filter,
    counts,
    total: statusCounts.reduce((sum, { count }) => sum + count, 0),
  };
}

function optionLabel(optionType: string, locale: Locale): string {
  const key = `option.${optionType}`;

  return hasMessage(key) ? t(locale, key) : optionType;
}

function toView(shipment: TassiShipment, locale: Locale): ShipmentView {
  return {
    id: shipment.id,
    shopifyOrderId: shipment.shopifyOrderId,
    orderName: shipment.orderName,
    option: optionLabel(shipment.optionType, locale),
    badge: shipmentBadge(shipment, locale),
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingNumber ? (trackingUrl(shipment.trackingNumber, trackingUrlTemplate()) ?? null) : null,
    error: shipment.status === "pending" ? null : shipment.error,
    label: labelAvailability(shipment),
    retryable: isRetryable(shipment),
    createdAt: shipment.createdAt.toISOString(),
  };
}

function labelAvailability(shipment: TassiShipment): LabelAvailability {
  if (!canHaveLabel(shipment) || endedBeforePickup(shipment)) return "none";

  return shipment.tassiStatus && isAcceptedByCarrier(shipment.tassiStatus) ? "printable" : "waiting";
}
