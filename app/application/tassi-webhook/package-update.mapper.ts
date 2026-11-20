/**
 * Reads the package carried by a Tassi "package.<status>" event.
 */
import type { TassiEvent } from "../../infrastructure/tassi/webhook-signature.server";

const PACKAGE_EVENT_PREFIX = "package.";

export interface PackageUpdate {
  tassiShipmentId: number;
  status: string;
  trackingNumber: string | null;
  happenedAt: Date;
}

/** null for "ping" or an event without a usable package. */
export function packageUpdateFromEvent(event: TassiEvent): PackageUpdate | null {
  if (!event.type.startsWith(PACKAGE_EVENT_PREFIX)) return null;

  const object = event.data?.object ?? {};
  const id = Number(object.id);
  if (!Number.isInteger(id) || id <= 0) return null;

  return {
    tassiShipmentId: id,
    status: nonEmptyString(object.status) ?? event.type.slice(PACKAGE_EVENT_PREFIX.length),
    trackingNumber: nonEmptyString(object.tracking_number),
    happenedAt: parseDateOrNow(event.created_at),
  };
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function parseDateOrNow(value: string): Date {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? new Date() : date;
}
