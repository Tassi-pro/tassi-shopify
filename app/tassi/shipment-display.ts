/**
 * Affichage d'une expédition dans la page « Expéditions » : libellé et couleur du statut.
 */
import { TASSI_STATUS_LABELS } from "./tassi-events.server";

export type BadgeTone = "success" | "critical" | "warning" | "info" | "neutral";

/** Statuts Tassi qui demandent l'attention du marchand. */
const PROBLEM_STATUSES = new Set(["exception", "cancelled", "route_rejected", "returned"]);
const DONE_STATUSES = new Set(["delivered", "confirm_delivered"]);

export function shipmentBadge(shipment: { status: string; tassiStatus: string | null }): {
  label: string;
  tone: BadgeTone;
} {
  // L'expédition n'a pas pu être créée chez Tassi (adresse, téléphone…).
  if (shipment.status === "failed") return { label: "Échec de création", tone: "critical" };

  // Créée et confirmée, mais Tassi n'a encore envoyé aucun statut.
  if (!shipment.tassiStatus) return { label: "Confirmée", tone: "info" };

  const label = TASSI_STATUS_LABELS[shipment.tassiStatus] ?? shipment.tassiStatus;
  if (DONE_STATUSES.has(shipment.tassiStatus)) return { label, tone: "success" };
  if (PROBLEM_STATUSES.has(shipment.tassiStatus)) return { label, tone: "critical" };
  if (shipment.tassiStatus === "delivery_attempted") return { label, tone: "warning" };

  return { label, tone: "neutral" };
}
