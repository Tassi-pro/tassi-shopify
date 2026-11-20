import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  shopifyRequestToTassi,
  tassiRatesToShopify,
  totalWeightKg,
  verifyShopifyHmac,
  type ShopifyRateRequest,
} from "./carrier-rates.server";
import { clearRatesCache, getCachedRates, ratesCacheKey, setCachedRates } from "./rates-cache.server";

const SECRET = "shpss_test_secret";

// Demande au format de Shopify (même structure que l'exemple de la documentation).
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

describe("authentification Shopify", () => {
  const body = JSON.stringify(REQUEST);
  const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("base64");

  it("accepte un appel signé par Shopify", () => {
    expect(verifyShopifyHmac(body, sign(body), SECRET)).toBe(true);
  });

  it("refuse un appel sans signature", () => {
    expect(verifyShopifyHmac(body, null, SECRET)).toBe(false);
  });

  it("refuse une signature faite avec un autre secret", () => {
    expect(verifyShopifyHmac(body, sign(body, "autre"), SECRET)).toBe(false);
  });

  it("refuse un corps modifié", () => {
    expect(verifyShopifyHmac(body.replace("Parakou", "Lomé"), sign(body), SECRET)).toBe(false);
  });

  it("refuse une signature mal formée sans planter", () => {
    expect(verifyShopifyHmac(body, "pas-du-base64", SECRET)).toBe(false);
  });
});

describe("Shopify → Tassi", () => {
  it("additionne les poids des articles à expédier, en kg", () => {
    // 2 × 450 g = 900 g ; la carte cadeau n'est pas expédiée
    expect(totalWeightKg(REQUEST.rate.items)).toBe(0.9);
    expect(totalWeightKg([{ quantity: 1, grams: 30 }])).toBe(0.1); // au moins 0,1 kg
    expect(totalWeightKg([{ quantity: 3, grams: 1234 }])).toBe(3.7);
  });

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
