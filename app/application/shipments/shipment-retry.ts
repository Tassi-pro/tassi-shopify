/**
 * Which shipments the merchant can retry, shared by the "Shipments" page and the retry use case.
 */
import { isEndedBeforePickup } from "../../domain/package-status";
import type { ShipmentRow } from "../../infrastructure/persistence/shipment.repository.server";

type ShipmentState = Pick<ShipmentRow, "status" | "tassiStatus">;

/** Confirmed on Tassi, then ended before any pickup (carrier refusal, cancelled by Tassi). */
export function endedBeforePickup(shipment: ShipmentState): boolean {
  return shipment.status === "confirmed" && !!shipment.tassiStatus && isEndedBeforePickup(shipment.tassiStatus);
}

/** Refused at creation (to fix in the order first), or ended by Tassi before any pickup. */
export function isRetryable(shipment: ShipmentState): boolean {
  return shipment.status === "failed" || endedBeforePickup(shipment);
}
