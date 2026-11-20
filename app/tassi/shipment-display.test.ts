import { describe, expect, it } from "vitest";

import { shipmentBadge } from "./shipment-display";

describe("statut affiché au marchand", () => {
  it("signale un échec de création", () => {
    expect(shipmentBadge({ status: "failed", tassiStatus: null })).toEqual({
      label: "Échec de création",
      tone: "critical",
    });
  });

  it("affiche « Confirmée » tant que Tassi n'a rien envoyé", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: null })).toEqual({ label: "Confirmée", tone: "info" });
  });

  it("colore selon le statut Tassi", () => {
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

  it("garde un statut inconnu tel quel", () => {
    expect(shipmentBadge({ status: "confirmed", tassiStatus: "nouveau_statut" }).label).toBe("nouveau_statut");
  });
});
