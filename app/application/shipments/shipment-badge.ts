/**
 * How a shipment's status is shown on the "Shipments" page: label and badge color.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";
import { isDelivered, isProblem, packageStatusLabel } from "../../domain/package-status";

export type BadgeTone = "success" | "critical" | "warning" | "info" | "neutral";

export interface ShipmentBadge {
  label: string;
  tone: BadgeTone;
}

export function shipmentBadge(
  shipment: { status: string; tassiStatus: string | null },
  locale: Locale = DEFAULT_LOCALE,
): ShipmentBadge {
  // The shipment could not be created on Tassi (address, phone…).
  if (shipment.status === "failed") return { label: t(locale, "badge.failed"), tone: "critical" };

  // Tassi was unreachable: the queue tries again by itself.
  if (shipment.status === "pending") return { label: t(locale, "badge.retrying"), tone: "warning" };

  // The order was cancelled in Shopify and the Tassi shipment with it.
  if (shipment.status === "cancelled") return { label: t(locale, "badge.cancelled"), tone: "neutral" };

  // Created and confirmed, but Tassi has not sent any status yet.
  if (!shipment.tassiStatus) return { label: t(locale, "badge.confirmed"), tone: "info" };

  return { label: packageStatusLabel(shipment.tassiStatus, locale), tone: toneFor(shipment.tassiStatus) };
}

function toneFor(packageStatus: string): BadgeTone {
  if (isDelivered(packageStatus)) return "success";
  if (isProblem(packageStatus)) return "critical";
  if (packageStatus === "delivery_attempted") return "warning";

  return "neutral";
}
