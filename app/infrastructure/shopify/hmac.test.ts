import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyShopifyHmac } from "./hmac.server";

const SECRET = "shpss_test_secret";
const body = JSON.stringify({ rate: { destination: { country: "BJ", city: "Parakou" }, items: [], currency: "EUR" } });

describe("authentification Shopify", () => {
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
