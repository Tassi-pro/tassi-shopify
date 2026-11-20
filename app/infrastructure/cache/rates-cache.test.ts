import { beforeEach, describe, expect, it } from "vitest";

import { clearRatesCache, getCachedRates, ratesCacheKey, setCachedRates } from "./rates-cache.server";

describe("cache des tarifs", () => {
  const params = {
    pickup_point_id: 109,
    destination: { country_code: "BJ", city: "Parakou" },
    package: { weight: 0.9 },
  };
  const value = { rates: [], international: false };

  beforeEach(() => clearRatesCache());

  it("renvoie un tarif mis en cache", () => {
    const key = ratesCacheKey("boutique.myshopify.com", "sandbox", params);
    setCachedRates(key, value, 0);

    expect(getCachedRates(key, 1000)).toBe(value);
  });

  it("oublie un tarif après 5 minutes", () => {
    const key = ratesCacheKey("boutique.myshopify.com", "sandbox", params);
    setCachedRates(key, value, 0);

    expect(getCachedRates(key, 5 * 60 * 1000 + 1)).toBeUndefined();
  });

  it("sépare les boutiques et les environnements", () => {
    const a = ratesCacheKey("a.myshopify.com", "sandbox", params);

    expect(ratesCacheKey("b.myshopify.com", "sandbox", params)).not.toBe(a);
    expect(ratesCacheKey("a.myshopify.com", "production", params)).not.toBe(a);
  });
});
