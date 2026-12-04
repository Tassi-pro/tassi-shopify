import { describe, expect, it } from "vitest";

import fr from "../../i18n/fr.json";
import type { ShopifyRateRequest } from "../../infrastructure/shopify/types";
import {
  fallbackShopifyRate,
  rateRequestLocale,
  shopifyRequestToTassi,
  tassiRatesToShopify,
} from "./checkout-rates.mapper";

// Request in the Shopify format (same structure as the example in the documentation).
const REQUEST: ShopifyRateRequest = {
  rate: {
    origin: { country: "BJ", city: "Cotonou" },
    destination: {
      country: "BJ",
      postal_code: null,
      province: null,
      city: "Parakou",
      address1: "Carrefour Banikanni",
      address2: "",
    },
    items: [
      { name: "Pagne", quantity: 2, grams: 450, price: 1500, requires_shipping: true },
      { name: "Gift card", quantity: 1, grams: 0, price: 2000, requires_shipping: false },
    ],
    currency: "EUR",
    locale: "fr",
  },
};

describe("Shopify → Tassi", () => {
  it("builds the getRates parameters", () => {
    expect(shopifyRequestToTassi(REQUEST, 109)).toEqual({
      params: {
        pickup_point_id: 109,
        destination: { country_code: "BJ", city: "Parakou", address: "Carrefour Banikanni" },
        package: { weight: 0.9 },
      },
    });
  });

  it("skips a shop that is not in euros", () => {
    const result = shopifyRequestToTassi({ rate: { ...REQUEST.rate, currency: "USD" } }, 109);

    expect(result).toHaveProperty("skip");
  });

  it("skips a cart with no weight", () => {
    const items = [{ quantity: 1, grams: 0 }];

    expect(shopifyRequestToTassi({ rate: { ...REQUEST.rate, items } }, 109)).toHaveProperty("skip");
  });
});

describe("Tassi → Shopify", () => {
  const NOW = new Date("2026-11-19T10:00:00Z");

  it("converts total_price to cents, never cost", () => {
    const [rate] = tassiRatesToShopify(
      [{ option_type: "economy", total_price: "11.35", carrier_cost: "11.13", estimated_days: 3 }],
      NOW,
    );

    expect(rate).toEqual({
      service_name: "Tassi Economy",
      service_code: "tassi_economy",
      total_price: "1135",
      currency: "EUR",
      description: "The lowest price · about 3 days",
      min_delivery_date: "2026-11-22",
      max_delivery_date: "2026-11-24",
    });
  });

  it("omits the dates when Tassi gives no delay", () => {
    const [rate] = tassiRatesToShopify([{ option_type: "express", total_price: "12.63" }], NOW);

    expect(rate.total_price).toBe("1263");
    expect(rate).not.toHaveProperty("min_delivery_date");
  });

  it("drops an option with an unreadable price rather than showing a wrong one", () => {
    const rates = tassiRatesToShopify(
      [
        { option_type: "express", total_price: "abc" },
        { option_type: "standard", total_price: "13.87" },
      ],
      NOW,
    );

    expect(rates.map((r) => r.service_code)).toEqual(["tassi_standard"]);
  });
});

describe("fallbackShopifyRate", () => {
  it("ships with the standard option at the merchant's price", () => {
    expect(fallbackShopifyRate(550)).toMatchObject({
      service_code: "tassi_standard",
      total_price: "550",
      currency: "EUR",
    });
  });

  it("names the rate in the requested locale, English by default", () => {
    expect(fallbackShopifyRate(550).service_name).toBe("Tassi delivery");
    expect(fallbackShopifyRate(550, "fr").service_name).toBe(fr["rates.fallback.name"]);
  });
});

describe("rateRequestLocale", () => {
  const request = (locale?: string) => ({ rate: { destination: {}, items: [], currency: "EUR", locale } });

  it("reads the locale of the Shopify rate request", () => {
    expect(rateRequestLocale(request("fr-FR"))).toBe("fr");
    expect(rateRequestLocale(request("en"))).toBe("en");
    expect(rateRequestLocale(request())).toBe("en");
  });
});
