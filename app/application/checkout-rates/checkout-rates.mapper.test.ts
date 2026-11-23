import { describe, expect, it } from "vitest";

import type { ShopifyRateRequest } from "../../infrastructure/shopify/types";
import { fallbackShopifyRate, shopifyRequestToTassi, tassiRatesToShopify } from "./checkout-rates.mapper";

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
      { name: "Carte cadeau", quantity: 1, grams: 0, price: 2000, requires_shipping: false },
    ],
    currency: "EUR",
    locale: "fr",
  },
};

describe("Shopify → Tassi", () => {
  it("construit les paramètres de getRates", () => {
    expect(shopifyRequestToTassi(REQUEST, 109)).toEqual({
      params: {
        pickup_point_id: 109,
        destination: { country_code: "BJ", city: "Parakou", address: "Carrefour Banikanni" },
        package: { weight: 0.9 },
      },
    });
  });

  it("ignore une boutique qui n'est pas en euros", () => {
    const result = shopifyRequestToTassi({ rate: { ...REQUEST.rate, currency: "USD" } }, 109);

    expect(result).toHaveProperty("skip");
  });

  it("ignore un panier sans poids", () => {
    const items = [{ quantity: 1, grams: 0 }];

    expect(shopifyRequestToTassi({ rate: { ...REQUEST.rate, items } }, 109)).toHaveProperty("skip");
  });
});

describe("Tassi → Shopify", () => {
  const NOW = new Date("2026-11-19T10:00:00Z");

  it("convertit total_price en centimes, jamais cost", () => {
    const [rate] = tassiRatesToShopify(
      [{ option_type: "economy", total_price: "11.35", carrier_cost: "11.13", estimated_days: 3 }],
      NOW,
    );

    expect(rate).toEqual({
      service_name: "Tassi Économique",
      service_code: "tassi_economy",
      total_price: "1135",
      currency: "EUR",
      description: "Le prix le plus bas · environ 3 jours",
      min_delivery_date: "2026-11-22",
      max_delivery_date: "2026-11-24",
    });
  });

  it("omet les dates si Tassi ne donne pas de délai", () => {
    const [rate] = tassiRatesToShopify([{ option_type: "express", total_price: "12.63" }], NOW);

    expect(rate.total_price).toBe("1263");
    expect(rate).not.toHaveProperty("min_delivery_date");
  });

  it("écarte une option au prix illisible plutôt que d'afficher un prix faux", () => {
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
});
