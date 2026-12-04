import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import { TassiApiError } from "../../infrastructure/tassi/errors";

const repository = vi.hoisted(() => ({
  findShipment: vi.fn(),
  recordShipment: vi.fn(),
  recordShipmentFailure: vi.fn(),
}));
const client = vi.hoisted(() => ({
  createShipment: vi.fn(),
  confirmShipment: vi.fn(),
  cancelShipment: vi.fn(),
  getRates: vi.fn(),
}));

vi.mock("../../infrastructure/persistence/shipment.repository.server", () => repository);
vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({ client, pickupPointId: 109 }),
}));

const { shipPaidOrder } = await import("./ship-paid-order.server");

const SHOP = "shop.myshopify.com";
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
    client.createShipment.mockResolvedValue(created("economy"));

    expect(await shipPaidOrder(SHOP, ORDER)).toBe("shipped");
    expect(client.confirmShipment).toHaveBeenCalledWith(88, "order-1001-confirm");
    expect(repository.recordShipment).toHaveBeenCalledWith(
      expect.objectContaining({ shopifyOrderId: "1001" }),
      expect.objectContaining({ status: "confirmed", tassiShipmentId: 351 }),
    );
  });

  it("cancels the unconfirmed shipment when the paid option is no longer offered", async () => {
    client.createShipment.mockResolvedValue(created("express"));
    client.cancelShipment.mockResolvedValue({});

    expect(await shipPaidOrder(SHOP, ORDER)).toBe("rejected");
    expect(client.confirmShipment).not.toHaveBeenCalled();
    expect(client.cancelShipment).toHaveBeenCalledWith(
      351,
      expect.objectContaining({ idempotencyKey: "order-1001-discard" }),
    );
    expect(repository.recordShipmentFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tassiShipmentId: null }),
    );
  });

  it("keeps the shipment ID when it could not be cancelled", async () => {
    client.createShipment.mockResolvedValue(created("express"));
    client.cancelShipment.mockRejectedValue(new Error("timeout"));

    expect(await shipPaidOrder(SHOP, ORDER)).toBe("rejected");
    expect(repository.recordShipmentFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tassiShipmentId: 351 }),
    );
  });

  it("records a failure through the guarded write, never over a confirmed shipment", async () => {
    client.createShipment.mockRejectedValue(
      new TassiApiError("Request in progress", 409, ["Request in progress"], {}, ""),
    );

    await shipPaidOrder(SHOP, ORDER);

    expect(repository.recordShipment).not.toHaveBeenCalled();
    expect(repository.recordShipmentFailure).toHaveBeenCalledTimes(1);
  });
});
