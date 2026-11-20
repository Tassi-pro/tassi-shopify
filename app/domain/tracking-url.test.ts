import { describe, expect, it } from "vitest";

import { trackingUrl } from "./tracking-url";

describe("trackingUrl", () => {
  it("builds the link only from a template", () => {
    expect(trackingUrl("TRK_1", "https://track.example/{tracking_number}")).toBe("https://track.example/TRK_1");
    expect(trackingUrl("TRK_1", undefined)).toBeUndefined();
    expect(trackingUrl("TRK_1", "https://track.example/")).toBeUndefined();
  });
});
