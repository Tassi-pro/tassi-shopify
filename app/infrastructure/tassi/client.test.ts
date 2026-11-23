import { describe, expect, it } from "vitest";

import { TassiClient } from "./client.server";
import { TassiApiError, TassiNetworkError, TassiValidationError } from "./errors";
import { idempotencyKeyForOrder } from "./idempotency";
import { findOption, findRate } from "./types";

// ─── Fake fetch: returns prepared responses and records the requests ────────

type Prepared = Response | Error;

function fakeFetch(...prepared: Prepared[]) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = prepared.shift();
    if (!next) throw new Error("Aucune réponse préparée");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;

  return { fn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const header = (call: { init: RequestInit }, name: string) => (call.init.headers as Record<string, string>)[name];

function makeClient(prepared: Prepared[], options: { maxRetries?: number } = {}) {
  const fake = fakeFetch(...prepared);
  const sleeps: number[] = [];
  const client = new TassiClient({
    apiKey: "tassi_sec_mkp_test",
    fetch: fake.fn,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...options,
  });

  return { client, calls: fake.calls, sleeps };
}

const RATES = {
  pickup_point_id: 109,
  destination: { latitude: 9.3514, longitude: 2.6305, city: "Parakou", country_code: "BJ" },
  package: { weight: 1.2 },
};

const SHIPMENT = {
  pickup_point_id: 109,
  customer: {
    firstname: "Awa",
    lastname: "Diallo",
    email: "awa@example.com",
    phone_prefix: "+229",
    phone_number: "97000000",
    address: "Carrefour Banikanni",
    city: "Parakou",
    country_code: "BJ",
  },
  package: { weight: 1.2, currency: "EUR", items: [{ description: "Pagne", quantity: 2, unit_value: 15 }] },
};

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("transport", () => {
  it("envoie la clé, le User-Agent et le JSON", async () => {
    const { client, calls } = makeClient([json(200, { rates: [], international: false })]);

    await client.getRates(RATES);

    expect(calls[0].url).toBe("https://sandbox-api.tassi.pro/rates");
    expect(calls[0].init.method).toBe("POST");
    expect(header(calls[0], "Authorization")).toBe("Bearer tassi_sec_mkp_test");
    expect(header(calls[0], "User-Agent")).toMatch(/^tassi-shopify\//);
    expect(header(calls[0], "Content-Type")).toBe("application/json");
    expect(JSON.parse(calls[0].init.body as string)).toEqual(RATES);
  });

  it("refuse une clé qui n'est pas secrète", () => {
    expect(() => new TassiClient({ apiKey: "tassi_pub_123" })).toThrow(/clé secrète/);
  });

  it("refuse une clé collée avec un retour à la ligne, sans la recopier dans l'erreur", () => {
    const pasted = "tassi_sec_mkp_abc\ntassi_sec_mkp_def";
    expect(() => new TassiClient({ apiKey: pasted })).toThrow(/clé secrète/);
    expect(() => new TassiClient({ apiKey: pasted })).not.toThrow(/abc/);
  });

  it("transforme une erreur de l'API en TassiApiError", async () => {
    const { client } = makeClient([json(422, { message: "No route available (no_carrier_for_segments)", errors: {} })]);

    const error = await client.getRates(RATES).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TassiApiError);
    expect((error as TassiApiError).kind).toBe("unprocessable");
    expect((error as TassiApiError).message).toBe("No route available (no_carrier_for_segments)");
  });

  it("lit un message sous forme de liste", async () => {
    const { client } = makeClient([json(422, { message: ["Name doit être rempli(e)", "City doit être rempli(e)"] })]);

    const error = (await client
      .request("POST", "/marketplace_module/pickup_points", { body: {} })
      .catch((e) => e)) as TassiApiError;

    expect(error.messages).toEqual(["Name doit être rempli(e)", "City doit être rempli(e)"]);
    expect(error.message).toBe("Name doit être rempli(e) ; City doit être rempli(e)");
  });

  it("gère un corps d'erreur non JSON", async () => {
    const { client } = makeClient([new Response("<html>Bad gateway</html>", { status: 502 })], { maxRetries: 0 });

    const error = (await client.getWallet().catch((e) => e)) as TassiApiError;

    expect(error.kind).toBe("server");
    expect(error.message).toBe("Erreur HTTP 502 renvoyée par l'API Tassi");
  });

  it("le suivi public part sans clé", async () => {
    const { client, calls } = makeClient([json(200, { shipment: {} })]);

    await client.tracking("TRK_D28A6BEF46281A67");

    expect(header(calls[0], "Authorization")).toBeUndefined();
    expect(calls[0].url).toBe("https://sandbox-api.tassi.pro/tracking/TRK_D28A6BEF46281A67");
  });
});

describe("nouveaux essais", () => {
  it("réessaie une lecture après une 5xx", async () => {
    const { client, calls, sleeps } = makeClient([json(503, {}), json(500, {}), json(200, { wallet: {} })]);

    await client.getWallet();

    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
  });

  it("abandonne après maxRetries", async () => {
    const { client, calls } = makeClient([json(500, {}), json(500, {}), json(500, {})]);

    await expect(client.getWallet()).rejects.toBeInstanceOf(TassiApiError);
    expect(calls).toHaveLength(3);
  });

  it("transforme une panne réseau en TassiNetworkError", async () => {
    const { client } = makeClient([new TypeError("fetch failed")], { maxRetries: 0 });

    await expect(client.getWallet()).rejects.toBeInstanceOf(TassiNetworkError);
  });

  it("ne réessaie jamais une 4xx", async () => {
    const { client, calls } = makeClient([json(422, { message: "Insufficient funds" })]);

    await expect(client.confirmShipment(614, "order-1042-confirm")).rejects.toBeInstanceOf(TassiApiError);
    expect(calls).toHaveLength(1);
  });

  it("garde la même Idempotency-Key à chaque essai", async () => {
    const { client, calls } = makeClient([
      new TypeError("fetch failed"),
      json(503, {}),
      json(201, { shipment: { id: 1 }, delivery_options: [] }),
    ]);

    await client.createShipment(SHIPMENT);

    const keys = calls.map((c) => header(c, "Idempotency-Key"));
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBeTruthy();
    expect(new Set(keys).size).toBe(1);
  });

  it("respecte Retry-After", async () => {
    const { client, sleeps } = makeClient([json(429, {}, { "Retry-After": "3" }), json(200, { wallet: {} })]);

    await client.getWallet();

    expect(sleeps).toEqual([3000]);
  });
});

describe("expéditions", () => {
  const problems = async (call: () => Promise<unknown>) => {
    const error = await call().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TassiValidationError);
    return (error as TassiValidationError).problems;
  };

  it("exige au moins un article, sans appel réseau", async () => {
    const { client, calls } = makeClient([]);

    const list = await problems(() =>
      client.createShipment({ ...SHIPMENT, package: { ...SHIPMENT.package, items: [] } }),
    );

    expect(list).toContain("Le colis doit contenir au moins un article.");
    expect(calls).toHaveLength(0);
  });

  it("exige l'adresse, même avec des coordonnées", async () => {
    const { client } = makeClient([]);
    const customer = { ...SHIPMENT.customer, address: "", latitude: 9.35, longitude: 2.63 };

    const list = await problems(() => client.createShipment({ ...SHIPMENT, customer }));

    expect(list).toContain("Destinataire : l'adresse est obligatoire, même avec des coordonnées GPS.");
  });

  it("exige un code SH à l'international", async () => {
    const { client } = makeClient([]);

    const list = await problems(() => client.createShipment(SHIPMENT, { international: true }));

    expect(list).toEqual(["Article 1 : le code SH est obligatoire pour un envoi international."]);
  });

  it("refuse une autre devise que l'euro", async () => {
    const { client } = makeClient([]);

    const list = await problems(() =>
      client.createShipment({ ...SHIPMENT, package: { ...SHIPMENT.package, currency: "XOF" } }),
    );

    expect(list).toEqual(["Seul l'euro (EUR) est accepté."]);
  });

  it("annule sans corps si aucune raison n'est donnée", async () => {
    const { client, calls } = makeClient([json(200, { message: "ok" })]);

    await client.cancelShipment(329);

    expect(calls[0].url).toBe("https://sandbox-api.tassi.pro/shipments/329/cancel");
    expect(calls[0].init.body).toBeUndefined();
  });

  it("le prix à afficher est total_price, pas cost", () => {
    const rates = {
      rates: [{ option_type: "economy" as const, total_price: "11.35", carrier_cost: "11.13" }],
      international: false,
    };
    const created = {
      shipment: { id: 1, tracking_number: "TRK", status: "created" },
      delivery_options: [{ option_type: "economy" as const, cost: "11.13", route: { id: 611 } }],
    };

    expect(findRate(rates, "economy")?.total_price).toBe("11.35");
    expect(findOption(created, "economy")?.route.id).toBe(611);
    expect(findOption(created, "express")).toBeUndefined();
  });

  it("dérive des clés d'idempotence stables", () => {
    expect(idempotencyKeyForOrder("1042", "confirm")).toBe("order-1042-confirm");
    expect(idempotencyKeyForOrder("#1042", "create", 2)).toBe("order-1042-create-2");
  });
});

describe("wallet", () => {
  it("convertit les montants du wallet en chaînes", async () => {
    // Raw body, exactly as the sandbox returned it during our tests.
    const raw = '{"wallet":{"balance":1000.0,"held_amount":11.35,"available_balance":988.65,"currency":"EUR"}}';
    const { client, calls } = makeClient([new Response(raw, { status: 200 })]);

    const { wallet } = await client.getWallet();

    expect(wallet).toMatchObject({ balance: "1000.00", held_amount: "11.35", available_balance: "988.65" });
    expect(calls[0].url).toBe("https://sandbox-api.tassi.pro/marketplace_module/wallet");
  });
});
