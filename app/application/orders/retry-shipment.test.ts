import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShipmentRow } from "../../infrastructure/persistence/shipment.repository.server";
import { TassiApiError, TassiNetworkError } from "@tassi/node";

const repository = vi.hoisted(() => ({
  findShopShipment: vi.fn(),
  startNewAttempt: vi.fn(),
  startOverWithNewShipment: vi.fn(),
}));
const fetchOrder = vi.hoisted(() => vi.fn());
const shipPaidOrder = vi.hoisted(() => vi.fn());
const cancelShipment = vi.hoisted(() => vi.fn());

vi.mock("../../infrastructure/persistence/shipment.repository.server", () => repository);
vi.mock("../../infrastructure/shopify/order.gateway.server", () => ({ fetchOrder }));
vi.mock("../../infrastructure/shopify/product-customs.gateway.server", () => ({ findHsCodes: vi.fn() }));
vi.mock("./ship-paid-order.server", () => ({ shipPaidOrder }));
vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({ client: { shipments: { cancel: cancelShipment } } }),
}));

const { retryShipment } = await import("./retry-shipment.server");

const SHOP = "shop.myshopify.com";
const ADMIN = {} as Parameters<typeof retryShipment>[0];
const ORDER = { id: 1005, name: "#1005" };

function shipment(overrides: Partial<ShipmentRow> = {}): ShipmentRow {
  return {
    id: 7,
    shop: SHOP,
    shopifyOrderId: "1005",
    orderName: "#1005",
    optionType: "economy",
    status: "confirmed",
    tassiShipmentId: 351,
    trackingNumber: "TRK_1",
    error: null,
    tassiStatus: "route_rejected",
    tassiStatusAt: new Date(),
    shopifyFulfillmentId: null,
    attempt: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("retryShipment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchOrder.mockResolvedValue(ORDER);
    shipPaidOrder.mockResolvedValue("shipped");
  });

  it("retries a shipment Tassi refused at creation with a new attempt", async () => {
    repository.findShopShipment.mockResolvedValue(shipment({ status: "failed", tassiStatus: null }));

    expect((await retryShipment(ADMIN, SHOP, 7)).ok).toBe(true);
    expect(repository.startNewAttempt).toHaveBeenCalledWith(7);
    expect(cancelShipment).not.toHaveBeenCalled();
    expect(shipPaidOrder).toHaveBeenCalledWith(SHOP, ORDER, expect.any(Function));
  });

  it("releases a shipment the carrier refused, then creates a new one", async () => {
    repository.findShopShipment.mockResolvedValue(shipment());

    expect((await retryShipment(ADMIN, SHOP, 7)).ok).toBe(true);
    expect(cancelShipment).toHaveBeenCalledWith(351, expect.objectContaining({ idempotencyKey: "order-1005-release" }));
    expect(repository.startOverWithNewShipment).toHaveBeenCalledWith(7);
    expect(shipPaidOrder).toHaveBeenCalled();
  });

  it("goes on when Tassi says there is nothing left to cancel", async () => {
    repository.findShopShipment.mockResolvedValue(shipment());
    cancelShipment.mockRejectedValueOnce(
      TassiApiError.fromResponse(422, JSON.stringify({ message: "Already cancelled" })),
    );

    expect((await retryShipment(ADMIN, SHOP, 7)).ok).toBe(true);
    expect(shipPaidOrder).toHaveBeenCalled();
  });

  it("stops when Tassi is unreachable, so funds are never held twice", async () => {
    repository.findShopShipment.mockResolvedValue(shipment());
    cancelShipment.mockRejectedValueOnce(new TassiNetworkError("timeout"));

    expect((await retryShipment(ADMIN, SHOP, 7)).ok).toBe(false);
    expect(repository.startOverWithNewShipment).not.toHaveBeenCalled();
    expect(shipPaidOrder).not.toHaveBeenCalled();
  });

  it("refuses an active shipment", async () => {
    repository.findShopShipment.mockResolvedValue(shipment({ tassiStatus: "pending_carrier_confirmation" }));

    expect((await retryShipment(ADMIN, SHOP, 7)).ok).toBe(false);
    expect(fetchOrder).not.toHaveBeenCalled();
  });
});
