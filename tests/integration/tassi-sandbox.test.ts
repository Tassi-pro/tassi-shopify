/**
 * Integration tests against the real Tassi sandbox: they check that the client and the
 * app's assumptions match what the API does.
 *
 * Run with: TASSI_API_KEY=tassi_sec_… pnpm test:integration
 * Without TASSI_API_KEY every test is skipped. Never point them at production: they create
 * (then cancel) shipments, which holds then releases funds on the wallet.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { TassiClient } from "../../app/infrastructure/tassi/client.server";
import { TassiApiError } from "../../app/infrastructure/tassi/errors";
import type { CreateShipmentParams, RatesParams } from "../../app/infrastructure/tassi/types";

const API_KEY = process.env.TASSI_API_KEY ?? "";
const BASE_URL = process.env.TASSI_SANDBOX_URL || undefined;

// Lomé, inside the sandbox network (24 demo cities).
const LOME = { latitude: 6.1319, longitude: 1.2228, city: "Lomé", country_code: "TG" };
// Agadez: outside the network, Tassi answers "No route available".
const AGADEZ = { latitude: 16.9742, longitude: 7.9865, city: "Agadez", country_code: "NE" };

describe.skipIf(!API_KEY)("Tassi sandbox", () => {
  let client: TassiClient;
  let pickupPointId: number;

  beforeAll(async () => {
    client = new TassiClient({ apiKey: API_KEY, baseUrl: BASE_URL, userAgentSuffix: "integration-tests" });
    const { pickup_points } = await client.listPickupPoints();
    const usable = pickup_points.find((point) => point.latitude != null && point.longitude != null);
    if (!usable) throw new Error("Le compte sandbox n'a aucun point de collecte avec coordonnées GPS.");
    pickupPointId = Number(usable.id);
  });

  const ratesTo = (destination: RatesParams["destination"]): RatesParams => ({
    pickup_point_id: pickupPointId,
    destination,
    package: { weight: 0.5 },
  });

  it("accepts the secret key and returns the wallet, amounts as decimal strings", async () => {
    const { wallet } = await client.getWallet();

    expect(wallet.currency).toBe("EUR");
    expect(wallet.available_balance).toMatch(/^-?\d+(\.\d+)?$/);
  });

  it("rejects a wrong key with a 401", async () => {
    const wrong = new TassiClient({ apiKey: "tassi_sec_mkp_wrong", baseUrl: BASE_URL, maxRetries: 0 });

    await expect(wrong.getWallet()).rejects.toMatchObject({ status: 401 });
  });

  it("quotes the three options in euros, prices as strings", async () => {
    const { rates, international } = await client.getRates(ratesTo(LOME));

    expect(typeof international).toBe("boolean");
    expect(rates.length).toBeGreaterThan(0);
    for (const rate of rates) {
      expect(["express", "standard", "economy"]).toContain(rate.option_type);
      expect(rate.total_price).toMatch(/^\d+(\.\d+)?$/);
    }
  });

  it("answers 422 outside the sandbox network", async () => {
    const error = await client.getRates(ratesTo(AGADEZ)).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TassiApiError);
    expect((error as TassiApiError).status).toBe(422);
  });

  it("refuses an international parcel without HS code, creates once per key, holds the quoted price", async () => {
    const { rates } = await client.getRates(ratesTo(LOME));
    const params: CreateShipmentParams = {
      pickup_point_id: pickupPointId,
      customer: {
        firstname: "Test",
        lastname: "Intégration",
        email: "integration-tests@example.com",
        phone_prefix: "+228",
        phone_number: "90123456",
        address: "Boulevard du 13 Janvier",
        ...LOME,
      },
      package: {
        weight: 0.5,
        currency: "EUR",
        description: "Test d'intégration tassi-shopify",
        // Lomé is abroad for a pickup point in Benin: customs need an HS code.
        items: [{ description: "T-shirt en coton", quantity: 1, unit_value: 10, hs_code: "610910" }],
      },
    };
    const key = `integration-${randomUUID()}`;

    const withoutHsCode = { ...params, package: { ...params.package, items: [{ ...params.package.items[0] }] } };
    delete withoutHsCode.package.items[0].hs_code;
    const refusal = await client
      .createShipment(withoutHsCode, { idempotencyKey: `${key}-no-hs-code` })
      .catch((caught: unknown) => caught);
    // The app asks for HS codes only across borders: Tassi must refuse the same way.
    expect((refusal as TassiApiError).message).toMatch(/code SH/);

    const created = await client.createShipment(params, { idempotencyKey: `${key}-create` });
    const replayed = await client.createShipment(params, { idempotencyKey: `${key}-create` });
    expect(replayed.shipment.id).toBe(created.shipment.id);

    const option = created.delivery_options[0];
    expect(option).toBeDefined();
    const quoted = rates.find((rate) => rate.option_type === option.option_type);

    try {
      const before = await client.getWallet();
      await client.confirmShipment(option.route.id, `${key}-confirm`);
      const after = await client.getWallet();

      // The price shown at checkout is exactly the amount held at confirmation.
      if (quoted) {
        const held = Number(after.wallet.held_amount) - Number(before.wallet.held_amount);
        expect(held.toFixed(2)).toBe(Number(quoted.total_price).toFixed(2));
      }
    } finally {
      await client.cancelShipment(created.shipment.id, {
        reason: "Test d'intégration",
        idempotencyKey: `${key}-cancel`,
      });
    }
  });
});
