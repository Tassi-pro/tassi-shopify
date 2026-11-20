import { describe, expect, it } from "vitest";

import { fulfillmentEventStatus } from "./fulfillment-event.mapper";

describe("fulfillmentEventStatus", () => {
  it("translates Tassi statuses into Shopify events", () => {
    expect(fulfillmentEventStatus("in_transit")).toBe("IN_TRANSIT");
    expect(fulfillmentEventStatus("confirm_delivered")).toBe("DELIVERED");
    expect(fulfillmentEventStatus("confirmed")).toBeNull();
  });
});
