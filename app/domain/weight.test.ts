import { describe, expect, it } from "vitest";

import { gramsToParcelKg, totalShippableGrams, weightToGrams } from "./weight";

const ITEMS = [
  { quantity: 2, grams: 450, requires_shipping: true },
  { quantity: 1, grams: 0, requires_shipping: false },
];

describe("poids du colis", () => {
  it("additionne les poids des articles à expédier, en kg", () => {
    // 2 × 450 g = 900 g; the gift card is not shipped
    expect(gramsToParcelKg(totalShippableGrams(ITEMS))).toBe(0.9);
    expect(gramsToParcelKg(totalShippableGrams([{ quantity: 1, grams: 30 }]))).toBe(0.1); // at least 0.1 kg
    expect(gramsToParcelKg(totalShippableGrams([{ quantity: 3, grams: 1234 }]))).toBe(3.7);
  });

  it("renvoie 0 quand il n'y a rien à peser", () => {
    expect(gramsToParcelKg(0)).toBe(0);
  });
});

describe("weightToGrams", () => {
  it("converts Shopify weight units", () => {
    expect(weightToGrams({ value: 1.2, unit: "KILOGRAMS" })).toBe(1200);
    expect(weightToGrams({ value: 1, unit: "POUNDS" })).toBe(454);
    expect(weightToGrams({ value: 0, unit: "GRAMS" })).toBe(0);
    expect(weightToGrams(null)).toBe(0);
  });
});
