/**
 * Lecture des événements Tassi (webhooks package.<statut>)
 */
import type { TassiEvent } from "./webhook.server";

/** Libellés des statuts Tassi, pour le marchand. */
export const TASSI_STATUS_LABELS: Record<string, string> = {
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

export interface PackageUpdate {
  tassiShipmentId: number;
  status: string;
  trackingNumber: string | null;
  happenedAt: Date;
}

/**
 * Extrait le colis d'un événement "package.<statut>".
 * null pour "ping" ou un événement sans colis exploitable.
 */
export function packageUpdateFromEvent(event: TassiEvent): PackageUpdate | null {
  if (!event.type.startsWith("package.")) return null;

  const object = event.data?.object ?? {};
  const id = Number(object.id);
  if (!Number.isInteger(id) || id <= 0) return null;

  const status =
    typeof object.status === "string" && object.status !== "" ? object.status : event.type.slice("package.".length);
  const trackingNumber = typeof object.tracking_number === "string" ? object.tracking_number : null;
  const happenedAt = new Date(event.created_at);

  return {
    tassiShipmentId: id,
    status,
    trackingNumber,
    happenedAt: Number.isNaN(happenedAt.getTime()) ? new Date() : happenedAt,
  };
}

/**
 * Les webhooks peuvent arriver dans le désordre : on n'applique un statut
 * que s'il est plus récent que celui déjà enregistré.
 */
export function isNewerStatus(happenedAt: Date, currentAt: Date | null | undefined): boolean {
  return !currentAt || happenedAt.getTime() >= currentAt.getTime();
}
