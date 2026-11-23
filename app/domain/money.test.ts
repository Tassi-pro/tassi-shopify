import { describe, expect, it } from "vitest";

import { fromCents, normalizeAmount, parseAmountInput, toCents } from "./money";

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

describe("parseAmountInput", () => {
  it("accepts the ways a merchant types an amount", () => {
    expect(parseAmountInput("5")).toBe(500);
    expect(parseAmountInput("5,5")).toBe(550);
    expect(parseAmountInput(" 12.90 ")).toBe(1290);
    expect(parseAmountInput("0")).toBe(0);
  });

  it("rejects anything else", () => {
    expect(parseAmountInput("")).toBeNull();
    expect(parseAmountInput("-3")).toBeNull();
    expect(parseAmountInput("abc")).toBeNull();
    expect(parseAmountInput("1.999")).toBeNull();
  });
});
