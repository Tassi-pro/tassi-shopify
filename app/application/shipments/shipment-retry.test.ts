import { describe, expect, it } from "vitest";

import { endedBeforePickup, isRetryable } from "./shipment-retry";

describe("isRetryable", () => {
  it("lets the merchant retry a shipment Tassi refused at creation", () => {
    expect(isRetryable({ status: "failed", tassiStatus: null })).toBe(true);
  });

  it("lets the merchant retry a shipment ended before pickup", () => {
    expect(isRetryable({ status: "confirmed", tassiStatus: "route_rejected" })).toBe(true);
    expect(isRetryable({ status: "confirmed", tassiStatus: "cancelled" })).toBe(true);
  });

  it("never retries an active, shipped or cancelled-in-Shopify shipment", () => {
    for (const tassiStatus of [null, "pending_carrier_confirmation", "confirmed", "in_transit", "exception"]) {
      expect(isRetryable({ status: "confirmed", tassiStatus })).toBe(false);
    }
    expect(isRetryable({ status: "cancelled", tassiStatus: "cancelled" })).toBe(false);
  });
});

describe("endedBeforePickup", () => {
  it("only concerns shipments still confirmed on the app side", () => {
    expect(endedBeforePickup({ status: "confirmed", tassiStatus: "route_rejected" })).toBe(true);
    expect(endedBeforePickup({ status: "failed", tassiStatus: "route_rejected" })).toBe(false);
  });
});
