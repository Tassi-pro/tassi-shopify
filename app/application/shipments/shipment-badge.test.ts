import { describe, expect, it } from "vitest";

import { shipmentBadge } from "./shipment-badge";

describe("shipmentBadge", () => {
  it("flags a creation failure", () => {
    expect(shipmentBadge({ status: "failed", tassiStatus: null })).toEqual({
      label: "Échec de création",
      tone: "critical",
    });
  });

  it("shows « Annulée » once the order was cancelled", () => {
    expect(shipmentBadge({ status: "cancelled", tassiStatus: "in_transit" })).toEqual({
      label: "Annulée",
      tone: "neutral",
    });
  });

  it("shows « Confirmée » until Tassi sends something", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: null })).toEqual({ label: "Confirmée", tone: "info" });
  });

  it("colors by Tassi status", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "delivered" })).toEqual({
      label: "Livrée",
      tone: "success",
    });
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "route_rejected" }).tone).toBe("critical");
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "delivery_attempted" }).tone).toBe("warning");
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "in_transit" })).toEqual({
      label: "En transit",
      tone: "neutral",
    });
  });

  it("keeps an unknown status as is", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "new_status" }).label).toBe("new_status");
  });
});
