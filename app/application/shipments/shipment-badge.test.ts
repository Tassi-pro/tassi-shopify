import fr from "../../i18n/fr.json";
import { describe, expect, it } from "vitest";

import { shipmentBadge } from "./shipment-badge";

describe("shipmentBadge", () => {
  it("translates the labels to French", () => {
    expect(shipmentBadge({ status: "failed", tassiStatus: null }, "fr").label).toBe(fr["badge.failed"]);
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "delivered" }, "fr").label).toBe(
      fr["package_status.delivered"],
    );
  });

  it("flags a creation failure", () => {
    expect(shipmentBadge({ status: "failed", tassiStatus: null })).toEqual({
      label: "Creation failed",
      tone: "critical",
    });
  });

  it("shows a shipment the queue still retries as retrying, not failed", () => {
    expect(shipmentBadge({ status: "pending", tassiStatus: null })).toEqual({
      label: "Retrying automatically",
      tone: "warning",
    });
  });

  it("shows Cancelled once the order was cancelled", () => {
    expect(shipmentBadge({ status: "cancelled", tassiStatus: "in_transit" })).toEqual({
      label: "Cancelled",
      tone: "neutral",
    });
  });

  it("shows Confirmed until Tassi sends something", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: null })).toEqual({ label: "Confirmed", tone: "info" });
  });

  it("colors by Tassi status", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "delivered" })).toEqual({
      label: "Delivered",
      tone: "success",
    });
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "route_rejected" }).tone).toBe("critical");
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "delivery_attempted" }).tone).toBe("warning");
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "in_transit" })).toEqual({
      label: "In transit",
      tone: "neutral",
    });
  });

  it("keeps an unknown status as is", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "new_status" }).label).toBe("new_status");
  });
});
