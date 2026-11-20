/**
 * In-memory cache of shipping rates, kept a few minutes per destination and weight.
 *
 * Shopify asks for rates several times during one checkout (each address change,
 * each page reload): the cache spares Tassi identical calls and keeps checkout fast.
 */
import type { RatesParams, RatesResponse } from "../tassi/types";

const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 1000;

interface CacheEntry {
  expiresAt: number;
  value: RatesResponse;
}

const cache = new Map<string, CacheEntry>();

/** Normalises the destination so trivial differences (case, spaces) share one entry. */
export function ratesCacheKey(shop: string, environment: string, params: RatesParams): string {
  const { destination, package: parcel } = params;

  return JSON.stringify([
    shop,
    environment,
    params.pickup_point_id,
    destination.country_code,
    (destination.postal_code ?? "").trim().toUpperCase(),
    (destination.city ?? "").trim().toLowerCase(),
    (destination.address ?? "").trim().toLowerCase(),
    parcel.weight.toFixed(1),
  ]);
}

export function getCachedRates(key: string, now = Date.now()): RatesResponse | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;

  if (entry.expiresAt <= now) {
    cache.delete(key);
    return undefined;
  }

  return entry.value;
}

export function setCachedRates(key: string, value: RatesResponse, now = Date.now()): void {
  if (cache.size >= MAX_ENTRIES) evictOldestEntry();

  cache.set(key, { expiresAt: now + TTL_MS, value });
}

/** For tests. */
export function clearRatesCache(): void {
  cache.clear();
}

function evictOldestEntry(): void {
  // A Map keeps insertion order, so the first key is the oldest one.
  const oldest = cache.keys().next().value;
  if (oldest !== undefined) cache.delete(oldest);
}
