/**
 * Statuses of a Tassi package, as sent in the "package.<status>" webhooks.
 */

/** Labels shown to the merchant. */
const STATUS_LABELS: Record<string, string> = {
  created: "Créée",
  pending_carrier_confirmation: "En attente du transporteur",
  confirmed: "Acceptée par le transporteur",
  label_printed: "Étiquette imprimée",
  awaiting_pickup: "En attente d'enlèvement",
  picked_up: "Enlevée",
  in_transit: "En transit",
  out_for_delivery: "En cours de livraison",
  delivery_attempted: "Tentative de livraison",
  delivered: "Livrée",
  confirm_delivered: "Livraison confirmée",
  exception: "Incident",
  cancelled: "Annulée",
  route_rejected: "Refusée par le transporteur",
  returned: "Retournée",
};

/** From these statuses on, the parcel has left: the order is marked "shipped". */
const SHIPPED_STATUSES = new Set([
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivery_attempted",
  "delivered",
  "confirm_delivered",
]);

/** A carrier accepted the shipment but has not picked it up yet: Tassi has generated the label. */
const ACCEPTED_STATUSES = new Set(["confirmed", "label_printed", "awaiting_pickup"]);

const DELIVERED_STATUSES = new Set(["delivered", "confirm_delivered"]);

/**
 * Tassi ended the shipment before any pickup (carrier refused the route, Tassi cancelled it):
 * it will never leave, a new shipment is needed.
 */
const ENDED_BEFORE_PICKUP_STATUSES = new Set(["route_rejected", "cancelled"]);

/** Statuses that need the merchant's attention. */
const PROBLEM_STATUSES = new Set(["exception", "cancelled", "route_rejected", "returned"]);

/** An unknown status is shown as is. */
export function packageStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function isShipped(status: string): boolean {
  return SHIPPED_STATUSES.has(status);
}

/** From this point on, a carrier took the shipment and its label can be printed. */
export function isAcceptedByCarrier(status: string): boolean {
  return ACCEPTED_STATUSES.has(status) || isShipped(status);
}

export function isDelivered(status: string): boolean {
  return DELIVERED_STATUSES.has(status);
}

export function isEndedBeforePickup(status: string): boolean {
  return ENDED_BEFORE_PICKUP_STATUSES.has(status);
}

export function isProblem(status: string): boolean {
  return PROBLEM_STATUSES.has(status);
}

/**
 * Webhooks may arrive out of order: a status is only applied when it is at least
 * as recent as the one already recorded.
 */
export function isNewerStatus(happenedAt: Date, currentAt: Date | null | undefined): boolean {
  return !currentAt || happenedAt.getTime() >= currentAt.getTime();
}
