/**
 * Cache des frais de port en mémoire, quelques minutes par destination et par poids.
 */
import type { RatesParams, RatesResponse } from "./client.server";

const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 1000;

const cache = new Map<string, { expiresAt: number; value: RatesResponse }>();

export function ratesCacheKey(shop: string, environment: string, params: RatesParams): string {
  const d = params.destination;

  return JSON.stringify([
    shop,
    environment,
    params.pickup_point_id,
    d.country_code,
    (d.postal_code ?? "").trim().toUpperCase(),
    (d.city ?? "").trim().toLowerCase(),
    (d.address ?? "").trim().toLowerCase(),
    params.package.weight.toFixed(1),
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
  if (cache.size >= MAX_ENTRIES) {
    // Le plus ancien en premier : une Map garde l'ordre d'insertion.
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: now + TTL_MS, value });
}

/** Pour les tests. */
export function clearRatesCache(): void {
  cache.clear();
}
