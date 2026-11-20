/**
 * Parcel weight.
 *
 * Shopify gives weights in grams per item; Tassi expects the parcel weight in kg,
 * with a precision of 0.1 kg.
 */

const GRAMS_PER_TENTH_OF_KG = 100;
const MIN_PARCEL_WEIGHT_KG = 0.1;

export interface WeighedItem {
  quantity: number;
  grams?: number | null;
  requires_shipping?: boolean | null;
}

/** Total weight in grams of the items that must be shipped. Negative values count as zero. */
export function totalShippableGrams(items: WeighedItem[]): number {
  return items
    .filter((item) => item.requires_shipping !== false)
    .reduce((sum, item) => sum + Math.max(0, item.grams ?? 0) * Math.max(0, item.quantity), 0);
}

/**
 * Grams → kg, rounded to the nearest 0.1 kg, with a minimum of 0.1 kg.
 * Returns 0 when there is nothing to weigh, so callers can reject the parcel.
 */
export function gramsToParcelKg(grams: number): number {
  if (grams <= 0) return 0;

  return Math.max(MIN_PARCEL_WEIGHT_KG, Math.round(grams / GRAMS_PER_TENTH_OF_KG) / 10);
}
