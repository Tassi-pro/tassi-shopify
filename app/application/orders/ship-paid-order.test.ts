import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import { TassiApiError, TassiNetworkError } from "@tassi/node";

const repository = vi.hoisted(() => ({
  findShipment: vi.fn(),
  recordShipment: vi.fn(),
  recordShipmentFailure: vi.fn(),
  recordShipmentRetrying: vi.fn(),
}));
const client = vi.hoisted(() => ({
  shipments: { create: vi.fn(), confirm: vi.fn(), cancel: vi.fn() },
  rates: { get: vi.fn() },
}));

vi.mock("../../infrastructure/persistence/shipment.repository.server", () => repository);
vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({ client, pickupPointId: 109 }),
}));

const { shipPaidOrder } = await import("./ship-paid-order.server");

const SHOP = "shop.myshopify.com";
const TUNING = { timeoutMs: 1000, maxRetries: 0 };
const findHsCodes = vi.fn(async () => new Map<string, string>());
const ORDER: ShopifyOrder = {
  id: 1001,
  name: "#1001",
  email: "client@example.com",
  currency: "EUR",
  shipping_lines: [{ code: "tassi_economy", title: "Tassi Economy", source: "Tassi", price: "3.59" }],
  shipping_address: {
    first_name: "Ricardo",
    last_name: "Murphy",
    address1: "Rue 12.150",
    address2: null,
    city: "Cotonou",
    country_code: "BJ",
    phone: "+2290196493732",
    latitude: 6.3654,
    longitude: 2.4183,
  },
  line_items: [{ title: "Product", quantity: 1, grams: 500, price: "75.00", requires_shipping: true }],
};

const created = (optionType: string) => ({
  shipment: { id: 351, tracking_number: "TRK_1" },
  delivery_options: [{ option_type: optionType, route: { id: 88 } }],
});

beforeEach(() => {
  vi.clearAllMocks();
  repository.findShipment.mockResolvedValue(null);
});

describe("paid order", () => {
  it("creates and confirms the option paid by the customer", async () => {
    client.shipments.create.mockResolvedValue(created("economy"));

    expect(await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING)).toBe("shipped");
    expect(client.shipments.confirm).toHaveBeenCalledWith(88, { idempotencyKey: "order-1001-confirm" });
    expect(repository.recordShipment).toHaveBeenCalledWith(
      expect.objectContaining({ shopifyOrderId: "1001" }),
      expect.objectContaining({ status: "confirmed", tassiShipmentId: 351 }),
    );
  });

  it("cancels the unconfirmed shipment when the paid option is no longer offered", async () => {
    client.shipments.create.mockResolvedValue(created("express"));
    client.shipments.cancel.mockResolvedValue({});

    expect(await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING)).toBe("rejected");
    expect(client.shipments.confirm).not.toHaveBeenCalled();
    expect(client.shipments.cancel).toHaveBeenCalledWith(
      351,
      expect.objectContaining({ idempotencyKey: "order-1001-discard" }),
    );
    expect(repository.recordShipmentFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tassiShipmentId: null }),
    );
  });

  it("keeps the shipment ID when it could not be cancelled", async () => {
    client.shipments.create.mockResolvedValue(created("express"));
    client.shipments.cancel.mockRejectedValue(new Error("timeout"));

    expect(await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING)).toBe("rejected");
    expect(repository.recordShipmentFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tassiShipmentId: 351 }),
    );
  });

  it("records a retrying state through the guarded write, never over a confirmed shipment", async () => {
    client.shipments.create.mockRejectedValue(
      TassiApiError.fromResponse(409, JSON.stringify({ message: "Request in progress" }), true),
    );

    await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING);

    expect(repository.recordShipment).not.toHaveBeenCalled();
    expect(repository.recordShipmentRetrying).toHaveBeenCalledTimes(1);
  });

  it("records a temporary failure as retrying, never as failed", async () => {
    client.shipments.create.mockRejectedValue(new TassiNetworkError("timeout"));

    expect(await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING)).toBe("retry_later");
    expect(repository.recordShipmentRetrying).toHaveBeenCalledWith(
      expect.objectContaining({ shopifyOrderId: "1001" }),
      { error: "timeout" },
    );
    expect(repository.recordShipmentFailure).not.toHaveBeenCalled();
  });

  it("records a permanent failure as failed", async () => {
    client.shipments.create.mockRejectedValue(
      TassiApiError.fromResponse(422, JSON.stringify({ message: "Invalid address" })),
    );

    expect(await shipPaidOrder(SHOP, ORDER, findHsCodes, TUNING)).toBe("rejected");
    expect(repository.recordShipmentFailure).toHaveBeenCalledTimes(1);
    expect(repository.recordShipmentRetrying).not.toHaveBeenCalled();
  });

  it("ends an order cancelled while it waited as cancelled, not failed", async () => {
    expect(await shipPaidOrder(SHOP, { ...ORDER, cancelled_at: "2026-12-11T10:00:00Z" }, findHsCodes, TUNING)).toBe(
      "cancelled",
    );
    expect(client.shipments.create).not.toHaveBeenCalled();
    expect(repository.recordShipment).toHaveBeenCalledWith(expect.objectContaining({ shopifyOrderId: "1001" }), {
      status: "cancelled",
      error: null,
    });
    expect(repository.recordShipmentFailure).not.toHaveBeenCalled();
  });
});
