import { describe, expect, it } from "vitest";

import type { TassiEvent } from "../../infrastructure/tassi/webhook-signature.server";
import { packageUpdateFromEvent } from "./package-update.mapper";

function event(type: string, object: Record<string, unknown>, createdAt = "2026-11-20T10:00:00Z"): TassiEvent {
  return { id: 1, type, created_at: createdAt, data: { object } };
}

describe("packageUpdateFromEvent", () => {
  it("reads the package of a package.* event", () => {
    expect(
      packageUpdateFromEvent(event("package.in_transit", { id: 345, status: "in_transit", tracking_number: "TRK_1" })),
    ).toEqual({
      tassiShipmentId: 345,
      status: "in_transit",
      trackingNumber: "TRK_1",
      happenedAt: new Date("2026-11-20T10:00:00Z"),
    });
  });

  it("takes the status from the type when the object does not give it", () => {
    expect(packageUpdateFromEvent(event("package.delivered", { id: 345 }))?.status).toBe("delivered");
  });

  it("ignores ping and events without a package", () => {
    expect(packageUpdateFromEvent(event("ping", {}))).toBeNull();
    expect(packageUpdateFromEvent(event("package.delivered", {}))).toBeNull();
  });
});
