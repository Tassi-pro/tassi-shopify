/**
 * Groups shipments the way the merchant follows them: on the home page counters
 * and as filters of the Shipments page.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";

export const SHIPMENT_BUCKETS = ["preparing", "inTransit", "delivered", "needsAttention", "cancelled"] as const;

/**
 * - preparing: paid and sent to Tassi, not picked up yet.
 * - needsAttention: refused by Tassi, or a problem reported by the carrier.
 * - cancelled: the order was cancelled in Shopify.
 */
export type ShipmentBucket = (typeof SHIPMENT_BUCKETS)[number];

/** Counts per bucket, cancelled orders left out. */
export type ShipmentSummary = Record<Exclude<ShipmentBucket, "cancelled">, number>;

export function bucketLabel(bucket: ShipmentBucket, locale: Locale = DEFAULT_LOCALE): string {
  return t(locale, `bucket.${bucket}`);
}

export function parseShipmentBucket(value: string | null): ShipmentBucket | null {
  return (SHIPMENT_BUCKETS as readonly string[]).includes(value ?? "") ? (value as ShipmentBucket) : null;
}
