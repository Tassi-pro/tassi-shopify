import { describe, expect, it } from "vitest";

import { splitPhone } from "./phone";

describe("phone", () => {
  it("splits the dial code from the number", () => {
    expect(splitPhone("+2290196493732", "BJ")).toEqual({ prefix: "+229", number: "0196493732" });
    expect(splitPhone("+33 6 12 34 56 78", "FR")).toEqual({ prefix: "+33", number: "612345678" });
  });

  it("keeps the whole number when the dial code does not match the country", () => {
    expect(splitPhone("+33612345678", "BJ")).toEqual({ number: "+33612345678" });
  });
});
