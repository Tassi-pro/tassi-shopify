import { describe, expect, it } from "vitest";

import { isAcceptedByCarrier, isNewerStatus, isShipped, packageStatusLabel } from "./package-status";

describe("package status", () => {
  it("considers the parcel gone from the pickup on", () => {
    expect(isShipped("picked_up")).toBe(true);
    expect(isShipped("delivered")).toBe(true);
    expect(isShipped("pending_carrier_confirmation")).toBe(false);
    expect(isShipped("route_rejected")).toBe(false);
  });

  it("knows when a carrier accepted the shipment", () => {
    expect(isAcceptedByCarrier("pending_carrier_confirmation")).toBe(false);
    expect(isAcceptedByCarrier("confirmed")).toBe(true);
    expect(isAcceptedByCarrier("in_transit")).toBe(true);
    expect(isAcceptedByCarrier("route_rejected")).toBe(false);
  });

  it("labels a known status and keeps an unknown one as is", () => {
    expect(packageStatusLabel("in_transit")).toBe("In transit");
    expect(packageStatusLabel("new_status")).toBe("new_status");
  });

  it("does not apply an older status", () => {
    const at = new Date("2026-11-20T10:00:00Z");
    expect(isNewerStatus(at, null)).toBe(true);
    expect(isNewerStatus(at, new Date("2026-11-20T09:00:00Z"))).toBe(true);
    expect(isNewerStatus(at, new Date("2026-11-20T11:00:00Z"))).toBe(false);
  });
});
