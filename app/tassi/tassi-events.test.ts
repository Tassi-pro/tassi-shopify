import { describe, expect, it } from "vitest";

import { isNewerStatus, packageUpdateFromEvent } from "./tassi-events.server";
import type { TassiEvent } from "./webhook.server";

function event(type: string, object: Record<string, unknown>, createdAt = "2026-11-20T10:00:00Z"): TassiEvent {
  return { id: 1, type, created_at: createdAt, data: { object } };
}

describe("événements Tassi", () => {
  it("lit le colis d'un événement package.*", () => {
    expect(
      packageUpdateFromEvent(event("package.in_transit", { id: 345, status: "in_transit", tracking_number: "TRK_1" })),
    ).toEqual({
      tassiShipmentId: 345,
      status: "in_transit",
      trackingNumber: "TRK_1",
      happenedAt: new Date("2026-11-20T10:00:00Z"),
    });
  });

  it("déduit le statut du type si l'objet ne le donne pas", () => {
    expect(packageUpdateFromEvent(event("package.delivered", { id: 345 }))?.status).toBe("delivered");
  });

  it("ignore ping et les événements sans colis", () => {
    expect(packageUpdateFromEvent(event("ping", {}))).toBeNull();
    expect(packageUpdateFromEvent(event("package.delivered", {}))).toBeNull();
  });

  it("n'applique pas un statut plus ancien", () => {
    const at = new Date("2026-11-20T10:00:00Z");
    expect(isNewerStatus(at, null)).toBe(true);
    expect(isNewerStatus(at, new Date("2026-11-20T09:00:00Z"))).toBe(true);
    expect(isNewerStatus(at, new Date("2026-11-20T11:00:00Z"))).toBe(false);
  });
});
