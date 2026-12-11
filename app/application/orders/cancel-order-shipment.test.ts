import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShipmentRow } from "../../infrastructure/persistence/shipment.repository.server";
import { TassiApiError, TassiNetworkError } from "@tassi/node";

const repository = vi.hoisted(() => ({
  findShipment: vi.fn(),
  recordShipment: vi.fn(),
  recordShipmentCancelled: vi.fn(),
  recordShipmentError: vi.fn(),
}));
const cancelShipment = vi.hoisted(() => vi.fn());
const queue = vi.hoisted(() => ({ findQueuedPaidOrder: vi.fn(), removeIdlePaidOrder: vi.fn() }));

vi.mock("../../infrastructure/persistence/shipment.repository.server", () => repository);
vi.mock("../../infrastructure/persistence/paid-order-queue.repository.server", () => queue);
vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({ client: { shipments: { cancel: cancelShipment } } }),
}));

const { cancelOrderShipment } = await import("./cancel-order-shipment.server");

const SHOP = "shop.myshopify.com";
const ORDER = { id: 1042, name: "#1042", currency: "XOF" };
const TASSI_ORDER = {
  ...ORDER,
  shipping_lines: [{ code: "tassi_standard", title: "Tassi Standard", source: "Tassi", price: "3.59" }],
};

function shipment(overrides: Partial<ShipmentRow> = {}): ShipmentRow {
  return {
    id: 7,
    shop: SHOP,
    shopifyOrderId: "1042",
    orderName: "#1042",
    optionType: "standard",
    status: "confirmed",
    tassiShipmentId: 346,
    trackingNumber: "TRK_1",
    error: null,
    tassiStatus: null,
    tassiStatusAt: null,
    shopifyFulfillmentId: null,
    attempt: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("cancelOrderShipment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queue.findQueuedPaidOrder.mockResolvedValue(null);
  });

  it("drops an order still waiting in the queue", async () => {
    queue.findQueuedPaidOrder.mockResolvedValue({ id: 3 });
    queue.removeIdlePaidOrder.mockResolvedValue(true);
    repository.findShipment.mockResolvedValue(null);

    expect(await cancelOrderShipment(SHOP, TASSI_ORDER)).toBe("nothing_to_cancel");
    expect(queue.removeIdlePaidOrder).toHaveBeenCalledWith(3);
    expect(repository.recordShipment).toHaveBeenCalledWith(
      expect.objectContaining({ shopifyOrderId: "1042", optionType: "standard" }),
      { status: "cancelled" },
    );
  });

  it("ends a shipment waiting for a retry as cancelled, not failed", async () => {
    queue.findQueuedPaidOrder.mockResolvedValue({ id: 3 });
    queue.removeIdlePaidOrder.mockResolvedValue(true);
    repository.findShipment.mockResolvedValue(shipment({ status: "pending", tassiShipmentId: null }));

    expect(await cancelOrderShipment(SHOP, TASSI_ORDER)).toBe("nothing_to_cancel");
    expect(repository.recordShipmentCancelled).toHaveBeenCalledWith(7);
  });

  it("asks Shopify to resend while the shipment is being created", async () => {
    queue.findQueuedPaidOrder.mockResolvedValue({ id: 3 });
    queue.removeIdlePaidOrder.mockResolvedValue(false);

    expect(await cancelOrderShipment(SHOP, ORDER)).toBe("retry_later");
    expect(repository.findShipment).not.toHaveBeenCalled();
  });

  it("cancels on Tassi with a stable idempotency key", async () => {
    repository.findShipment.mockResolvedValue(shipment());

    expect(await cancelOrderShipment(SHOP, ORDER)).toBe("cancelled");
    expect(cancelShipment).toHaveBeenCalledWith(346, {
      reason: "Order cancelled in Shopify",
      idempotencyKey: "order-1042-cancel",
    });
    expect(repository.recordShipmentCancelled).toHaveBeenCalledWith(7);
  });

  it("does nothing without an active Tassi shipment", async () => {
    for (const row of [null, shipment({ status: "failed" }), shipment({ status: "cancelled" })]) {
      repository.findShipment.mockResolvedValue(row);
      expect(await cancelOrderShipment(SHOP, ORDER)).toBe("nothing_to_cancel");
    }
    expect(cancelShipment).not.toHaveBeenCalled();
  });

  it("warns the merchant when the parcel already left", async () => {
    repository.findShipment.mockResolvedValue(shipment({ tassiStatus: "in_transit" }));

    expect(await cancelOrderShipment(SHOP, ORDER)).toBe("already_gone");
    expect(cancelShipment).not.toHaveBeenCalled();
    expect(repository.recordShipmentError).toHaveBeenCalledWith(7, expect.stringContaining("already left"));
  });

  it("asks Shopify to retry on a transient failure", async () => {
    repository.findShipment.mockResolvedValue(shipment());
    cancelShipment.mockRejectedValueOnce(new TassiNetworkError("timeout"));

    expect(await cancelOrderShipment(SHOP, ORDER)).toBe("retry_later");
    expect(repository.recordShipmentCancelled).not.toHaveBeenCalled();
    expect(repository.recordShipmentError).not.toHaveBeenCalled();
  });

  it("records Tassi's refusal for the merchant", async () => {
    repository.findShipment.mockResolvedValue(shipment());
    cancelShipment.mockRejectedValueOnce(
      TassiApiError.fromResponse(422, JSON.stringify({ message: "Parcel picked up" })),
    );

    expect(await cancelOrderShipment(SHOP, ORDER)).toBe("rejected");
    expect(repository.recordShipmentError).toHaveBeenCalledWith(7, "Tassi refused the cancellation: Parcel picked up");
  });
});
