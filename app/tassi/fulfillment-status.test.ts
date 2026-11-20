import { describe, expect, it } from "vitest";

import { isShipped, shopifyEventStatus, trackingUrl } from "./fulfillment-status";

describe("suivi Shopify", () => {
  it("considère le colis parti à partir de l'enlèvement", () => {
    expect(isShipped("picked_up")).toBe(true);
    expect(isShipped("delivered")).toBe(true);
    expect(isShipped("pending_carrier_confirmation")).toBe(false);
    expect(isShipped("route_rejected")).toBe(false);
  });

  it("traduit les statuts Tassi en événements Shopify", () => {
    expect(shopifyEventStatus("in_transit")).toBe("IN_TRANSIT");
    expect(shopifyEventStatus("confirm_delivered")).toBe("DELIVERED");
    expect(shopifyEventStatus("confirmed")).toBeNull();
  });

  it("construit le lien de suivi seulement avec un modèle", () => {
    expect(trackingUrl("TRK_1", "https://suivi.example/{tracking_number}")).toBe("https://suivi.example/TRK_1");
    expect(trackingUrl("TRK_1", undefined)).toBeUndefined();
    expect(trackingUrl("TRK_1", "https://suivi.example/")).toBeUndefined();
  });
});
