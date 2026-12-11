/**
 * Which bucket a shipment belongs to. Server side: the package statuses come from @tassi/node,
 * which the browser bundle must not import (shipment-bucket.ts is shared with the pages).
 */
import { isDelivered, isProblem, isShipped } from "../../domain/package-status";
import type { ShipmentStatusCount } from "../../infrastructure/persistence/shipment.repository.server";
import type { ShipmentBucket, ShipmentSummary } from "./shipment-bucket";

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

export function summarizeShipments(counts: ShipmentStatusCount[]): ShipmentSummary {
  const summary: ShipmentSummary = { preparing: 0, inTransit: 0, delivered: 0, needsAttention: 0 };

  for (const { count, ...shipment } of counts) {
    const bucket = shipmentBucket(shipment);
    if (bucket !== "cancelled") summary[bucket] += count;
  }

  return summary;
}
