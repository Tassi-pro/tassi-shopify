import { describe, expect, it } from "vitest";

import en from "./en.json";
import fr from "./fr.json";
import { localeFromRequest, resolveLocale, t, localizedHref } from "./index";

describe("resolveLocale", () => {
  it.each([
    ["fr", "fr"],
    ["fr-FR", "fr"],
    ["FR_ca", "fr"],
    ["en", "en"],
    ["en-GB", "en"],
    ["de", "en"],
    ["", "en"],
    [null, "en"],
    [undefined, "en"],
  ])("resolves %s to %s", (input, expected) => {
    expect(resolveLocale(input)).toBe(expected);
  });
});

describe("localeFromRequest", () => {
  it("reads the locale query param Shopify adds to embedded requests", () => {
    expect(localeFromRequest(new Request("https://app.test/app?shop=a.myshopify.com&locale=fr-FR"))).toBe("fr");
    expect(localeFromRequest(new Request("https://app.test/app"))).toBe("en");
  });
});

describe("t", () => {
  it("translates and interpolates", () => {
    expect(t("en", "home.setup.heading", { done: 1, total: 4 })).toBe("Getting started · 1/4");
    expect(t("fr", "home.setup.heading", { done: 1, total: 4 })).toBe("Mise en route · 1/4");
  });

  it("keeps an unknown placeholder as is", () => {
    expect(t("en", "home.wallet.available")).toBe("{amount} available");
  });

  it("falls back to English for an unknown locale, and to the key for an unknown key", () => {
    expect(t("de" as "en", "nav.settings")).toBe("Settings");
    expect(t("en", "no.such.key" as "nav.home")).toBe("no.such.key");
  });

  it("has the same keys and placeholders in both catalogs", () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());

    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const [key, text] of Object.entries(en)) {
      expect(placeholders((fr as Record<string, string>)[key]), key).toEqual(placeholders(text));
    }
  });
});

describe("localizedHref", () => {
  it("adds the locale to an internal link", () => {
    expect(localizedHref("/app/settings", "fr")).toBe("/app/settings?locale=fr");
  });

  it("keeps the existing query string", () => {
    expect(localizedHref("/app/shipments?filter=needsAttention", "fr")).toBe(
      "/app/shipments?filter=needsAttention&locale=fr",
    );
  });
});
