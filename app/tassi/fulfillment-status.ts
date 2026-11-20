/**
 * Correspondance entre les statuts Tassi et le suivi Shopify.
 */

/** Statuts à partir desquels le colis est parti : on marque la commande « expédiée ». */
const SHIPPED_STATUSES = new Set([
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivery_attempted",
  "delivered",
  "confirm_delivered",
]);

export function isShipped(tassiStatus: string): boolean {
  return SHIPPED_STATUSES.has(tassiStatus);
}

/** Statut Tassi → événement de suivi Shopify (FulfillmentEventStatus). null : rien à publier. */
const EVENT_STATUSES: Record<string, string> = {
  picked_up: "CARRIER_PICKED_UP",
  in_transit: "IN_TRANSIT",
  out_for_delivery: "OUT_FOR_DELIVERY",
  delivery_attempted: "ATTEMPTED_DELIVERY",
  delivered: "DELIVERED",
  confirm_delivered: "DELIVERED",
  exception: "DELAYED",
  returned: "FAILURE",
};

export function shopifyEventStatus(tassiStatus: string): string | null {
  return EVENT_STATUSES[tassiStatus] ?? null;
}

/**
 * Lien de suivi pour le client, à partir d'un modèle du type
 */
export function trackingUrl(trackingNumber: string, template: string | undefined): string | undefined {
  if (!template || !template.includes("{tracking_number}")) return undefined;

  return template.replace("{tracking_number}", encodeURIComponent(trackingNumber));
}
