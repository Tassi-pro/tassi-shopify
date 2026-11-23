/**
 * Groups shipments the way the merchant follows them: on the home page counters
 * and as filters of the Shipments page.
 */
import { isDelivered, isProblem, isShipped } from "../../domain/package-status";
import type { ShipmentStatusCount } from "../../infrastructure/persistence/shipment.repository.server";

export const SHIPMENT_BUCKETS = ["preparing", "inTransit", "delivered", "needsAttention", "cancelled"] as const;

/**
 * - preparing: paid and sent to Tassi, not picked up yet.
 * - needsAttention: refused by Tassi, or a problem reported by the carrier.
 * - cancelled: the order was cancelled in Shopify.
 */
export type ShipmentBucket = (typeof SHIPMENT_BUCKETS)[number];

/** Counts per bucket, cancelled orders left out. */
export type ShipmentSummary = Record<Exclude<ShipmentBucket, "cancelled">, number>;

export const BUCKET_LABELS: Record<ShipmentBucket, string> = {
  preparing: "En préparation",
  inTransit: "En transit",
  delivered: "Livrées",
  needsAttention: "À traiter",
  cancelled: "Annulées",
};

export function shipmentBucket(shipment: { status: string; tassiStatus: string | null }): ShipmentBucket {
  const { status, tassiStatus } = shipment;
  if (status === "cancelled") return "cancelled";
  if (status === "failed") return "needsAttention";
  if (!tassiStatus) return "preparing";

  if (isProblem(tassiStatus)) return "needsAttention";
  if (isDelivered(tassiStatus)) return "delivered";
  if (isShipped(tassiStatus)) return "inTransit";

  return "preparing";
}

export function parseShipmentBucket(value: string | null): ShipmentBucket | null {
  return (SHIPMENT_BUCKETS as readonly string[]).includes(value ?? "") ? (value as ShipmentBucket) : null;
}

export function summarizeShipments(counts: ShipmentStatusCount[]): ShipmentSummary {
  const summary: ShipmentSummary = { preparing: 0, inTransit: 0, delivered: 0, needsAttention: 0 };

  for (const { count, ...shipment } of counts) {
    const bucket = shipmentBucket(shipment);
    if (bucket !== "cancelled") summary[bucket] += count;
  }

  return summary;
}
