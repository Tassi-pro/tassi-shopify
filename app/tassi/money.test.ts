import { describe, expect, it } from "vitest";

import { TassiApiError } from "./errors";
import { fromCents, normalizeAmount, toCents } from "./money";

describe("montants", () => {
  it("convertit en centimes", () => {
    expect(toCents("11.35")).toBe(1135);
    expect(toCents("74.5")).toBe(7450);
    expect(toCents("0.05")).toBe(5);
    expect(toCents("-2.5")).toBe(-250);
  });

  it("refuse plus de deux décimales", () => {
    expect(() => toCents("1.005")).toThrow();
    expect(() => toCents("abc")).toThrow();
  });

  it("reconvertit en chaîne", () => {
    expect(fromCents(1135)).toBe("11.35");
    expect(fromCents(5)).toBe("0.05");
    expect(fromCents(100000)).toBe("1000.00");
  });

  it("normalise les montants du wallet", () => {
    expect(normalizeAmount(988.65)).toBe("988.65");
    expect(normalizeAmount(1000)).toBe("1000.00");
    expect(normalizeAmount(0.1 + 0.2)).toBe("0.30");
    expect(normalizeAmount("74.5")).toBe("74.5");
    expect(normalizeAmount(null)).toBeNull();
  });
});

describe("erreurs", () => {
  it("lit un message simple", () => {
    const e = TassiApiError.fromResponse(404, '{"message":"Shipment not found","errors":{}}');

    expect(e.kind).toBe("not_found");
    expect(e.messages).toEqual(["Shipment not found"]);
    expect(e.message).toBe("Shipment not found");
  });

  it("lit une liste de messages", () => {
    const e = TassiApiError.fromResponse(422, '{"message":["Nom manquant",null,42,["imbriqué"]]}');

    expect(e.kind).toBe("unprocessable");
    expect(e.messages).toEqual(["Nom manquant", "42"]);
    expect(e.message).toBe("Nom manquant ; 42");
  });

  it("gère un corps qui n'est pas du JSON", () => {
    const e = TassiApiError.fromResponse(502, "<html>Bad gateway</html>");

    expect(e.kind).toBe("server");
    expect(e.message).toBe("Erreur HTTP 502 renvoyée par l'API Tassi");
    expect(e.responseBody).toBe("<html>Bad gateway</html>");
  });

  it("donne le bon nom à l'erreur", () => {
    expect(TassiApiError.fromResponse(401, "{}").name).toBe("TassiApiError");
  });
});
