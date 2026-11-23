import { beforeEach, describe, expect, it, vi } from "vitest";

import { TassiApiError, TassiNetworkError } from "../../infrastructure/tassi/errors";

const getRates = vi.hoisted(() => vi.fn());
const context = vi.hoisted(() => ({ fallbackRateCents: 550 as number | null }));

vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({
    client: { getRates },
    pickupPointId: 109,
    environment: "sandbox",
    fallbackRateCents: context.fallbackRateCents,
  }),
}));

const { quoteCheckoutRates } = await import("./quote-checkout-rates.server");

const REQUEST = {
  rate: {
    currency: "EUR",
    destination: { country: "BJ", city: "Cotonou", postal_code: null, address1: "Rue 1" },
    items: [{ grams: 500, quantity: 1, requires_shipping: true }],
  },
} as never;

describe("quoteCheckoutRates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    context.fallbackRateCents = 550;
  });

  it("returns the fallback rate when Tassi times out", async () => {
    getRates.mockRejectedValue(new TassiNetworkError("timeout"));

    const rates = await quoteCheckoutRates("timeout.myshopify.com", REQUEST);

    expect(rates).toHaveLength(1);
    expect(rates[0]).toMatchObject({ service_code: "tassi_standard", total_price: "550" });
  });

  it("returns nothing on a timeout when no fallback rate is set", async () => {
    context.fallbackRateCents = null;
    getRates.mockRejectedValue(new TassiNetworkError("timeout"));

    expect(await quoteCheckoutRates("nofallback.myshopify.com", REQUEST)).toEqual([]);
  });

  it("does not use the fallback when Tassi refuses the destination", async () => {
    getRates.mockRejectedValue(TassiApiError.fromResponse(422, JSON.stringify({ message: "Hors zone" })));

    expect(await quoteCheckoutRates("refused.myshopify.com", REQUEST)).toEqual([]);
  });
});
