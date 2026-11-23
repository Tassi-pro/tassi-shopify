/**
 * Read side of the "Shipments" page: the shop's latest shipments, ready to display,
 * optionally narrowed to one bucket ("in transit", "needs attention"…).
 */
import { isAcceptedByCarrier } from "../../domain/package-status";
import { trackingUrl } from "../../domain/tracking-url";
import { trackingUrlTemplate } from "../../infrastructure/config/env.server";
import {
  countShipmentsByStatus,
  listRecentShipments,
  type ShipmentRow,
} from "../../infrastructure/persistence/shipment.repository.server";
import { canHaveLabel } from "./get-shipping-label.server";
import { shipmentBadge, type ShipmentBadge } from "./shipment-badge";
import { endedBeforePickup, isRetryable } from "./shipment-retry";
import { SHIPMENT_BUCKETS, shipmentBucket, type ShipmentBucket } from "./shipment-bucket";

/** Most recent shipments looked at; filtering happens on them. */
const PAGE_SIZE = 250;

const OPTION_LABELS: Record<string, string> = {
  express: "Express",
  standard: "Standard",
  economy: "Économique",
};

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
export async function listShipments(shop: string, filter: ShipmentBucket | null): Promise<ShipmentList> {
  const [rows, statusCounts] = await Promise.all([listRecentShipments(shop, PAGE_SIZE), countShipmentsByStatus(shop)]);

  const counts = Object.fromEntries(SHIPMENT_BUCKETS.map((bucket) => [bucket, 0])) as Record<ShipmentBucket, number>;
  for (const { count, ...shipment } of statusCounts) counts[shipmentBucket(shipment)] += count;

  return {
    shipments: rows.filter((row) => !filter || shipmentBucket(row) === filter).map(toView),
    filter,
    counts,
    total: statusCounts.reduce((sum, { count }) => sum + count, 0),
  };
}

function toView(shipment: ShipmentRow): ShipmentView {
  return {
    id: shipment.id,
    shopifyOrderId: shipment.shopifyOrderId,
    orderName: shipment.orderName,
    option: OPTION_LABELS[shipment.optionType] ?? shipment.optionType,
    badge: shipmentBadge(shipment),
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingNumber ? (trackingUrl(shipment.trackingNumber, trackingUrlTemplate()) ?? null) : null,
    error: shipment.error,
    label: labelAvailability(shipment),
    retryable: isRetryable(shipment),
    createdAt: shipment.createdAt.toISOString(),
  };
}

function labelAvailability(shipment: ShipmentRow): LabelAvailability {
  if (!canHaveLabel(shipment) || endedBeforePickup(shipment)) return "none";

  return shipment.tassiStatus && isAcceptedByCarrier(shipment.tassiStatus) ? "printable" : "waiting";
}
