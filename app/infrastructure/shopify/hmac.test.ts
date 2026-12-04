import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyShopifyHmac } from "./hmac.server";

const SECRET = "shpss_test_secret";
const body = JSON.stringify({ rate: { destination: { country: "BJ", city: "Parakou" }, items: [], currency: "EUR" } });

describe("Shopify authentication", () => {
  const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("base64");

  it("accepts a call signed by Shopify", () => {
    expect(verifyShopifyHmac(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects a call without a signature", () => {
    expect(verifyShopifyHmac(body, null, SECRET)).toBe(false);
  });

  it("rejects a signature made with another secret", () => {
    expect(verifyShopifyHmac(body, sign(body, "autre"), SECRET)).toBe(false);
  });

  it("rejects a modified body", () => {
    expect(verifyShopifyHmac(body.replace("Parakou", "Lome"), sign(body), SECRET)).toBe(false);
  });

  it("rejects a malformed signature without crashing", () => {
    expect(verifyShopifyHmac(body, "not-base64", SECRET)).toBe(false);
  });
});
