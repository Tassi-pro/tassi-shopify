/**
 * Statuses of a Tassi package, as sent in the "package.<status>" webhooks.
 */
import { PackageStatus } from "@tassi/node";

import { DEFAULT_LOCALE, hasMessage, t, type Locale } from "../i18n";

/** From these statuses on, the parcel has left: the order is marked "shipped". */
const SHIPPED_STATUSES: string[] = [
  PackageStatus.PICKED_UP,
  PackageStatus.IN_TRANSIT,
  PackageStatus.OUT_FOR_DELIVERY,
  PackageStatus.DELIVERY_ATTEMPTED,
  PackageStatus.DELIVERED,
  PackageStatus.CONFIRM_DELIVERED,
];

/** A carrier accepted the shipment but has not picked it up yet: Tassi has generated the label. */
const ACCEPTED_STATUSES: string[] = [
  PackageStatus.CONFIRMED,
  PackageStatus.LABEL_PRINTED,
  PackageStatus.AWAITING_PICKUP,
];

const DELIVERED_STATUSES: string[] = [PackageStatus.DELIVERED, PackageStatus.CONFIRM_DELIVERED];

/**
 * Tassi ended the shipment before any pickup (carrier refused the route, Tassi cancelled it):
 * it will never leave, a new shipment is needed.
 */
const ENDED_BEFORE_PICKUP_STATUSES: string[] = [PackageStatus.ROUTE_REJECTED, PackageStatus.CANCELLED];

/** Statuses that need the merchant's attention. */
const PROBLEM_STATUSES: string[] = [
  PackageStatus.EXCEPTION,
  PackageStatus.CANCELLED,
  PackageStatus.ROUTE_REJECTED,
  PackageStatus.RETURNED,
];

/** Label shown to the merchant. An unknown status is shown as is. */
export function packageStatusLabel(status: string, locale: Locale = DEFAULT_LOCALE): string {
  const key = `package_status.${status}`;

  return hasMessage(key) ? t(locale, key) : status;
}

export function isShipped(status: string): boolean {
  return SHIPPED_STATUSES.includes(status);
}

/** From this point on, a carrier took the shipment and its label can be printed. */
export function isAcceptedByCarrier(status: string): boolean {
  return ACCEPTED_STATUSES.includes(status) || isShipped(status);
}

export function isDelivered(status: string): boolean {
  return DELIVERED_STATUSES.includes(status);
}

export function isEndedBeforePickup(status: string): boolean {
  return ENDED_BEFORE_PICKUP_STATUSES.includes(status);
}

export function isProblem(status: string): boolean {
  return PROBLEM_STATUSES.includes(status);
}

/**
 * Webhooks may arrive out of order: a status is only applied when it is at least
 * as recent as the one already recorded.
 */
export function isNewerStatus(happenedAt: Date, currentAt: Date | null | undefined): boolean {
  return !currentAt || happenedAt.getTime() >= currentAt.getTime();
}
