import { describe, expect, it } from "vitest";

import { parseShipmentBucket } from "./shipment-bucket";
import { shipmentBucket, summarizeShipments } from "./shipment-bucket.server";

describe("summarizeShipments", () => {
  it("groups shipments the way the merchant follows them", () => {
    expect(
      summarizeShipments([
        { status: "confirmed", tassiStatus: null, count: 1 },
        { status: "confirmed", tassiStatus: "pending_carrier_confirmation", count: 2 },
        { status: "confirmed", tassiStatus: "in_transit", count: 3 },
        { status: "confirmed", tassiStatus: "delivery_attempted", count: 1 },
        { status: "confirmed", tassiStatus: "confirm_delivered", count: 4 },
        { status: "confirmed", tassiStatus: "route_rejected", count: 1 },
        { status: "failed", tassiStatus: null, count: 2 },
        { status: "cancelled", tassiStatus: "cancelled", count: 5 },
      ]),
    ).toEqual({ preparing: 3, inTransit: 4, delivered: 4, needsAttention: 3 });
  });
});

describe("shipmentBucket", () => {
  it("puts a cancelled order apart, whatever Tassi says", () => {
    expect(shipmentBucket({ status: "cancelled", tassiStatus: "in_transit" })).toBe("cancelled");
  });

  it("reads a filter from the URL", () => {
    expect(parseShipmentBucket("inTransit")).toBe("inTransit");
    expect(parseShipmentBucket("unknown")).toBeNull();
    expect(parseShipmentBucket(null)).toBeNull();
  });
});
