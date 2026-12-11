import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueuedPaidOrderRow } from "../../infrastructure/persistence/paid-order-queue.repository.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";

const queue = vi.hoisted(() => ({
  claimNextPaidOrder: vi.fn(),
  enqueuePaidOrder: vi.fn(),
  removePaidOrder: vi.fn(),
  reschedulePaidOrder: vi.fn(),
}));
const shipments = vi.hoisted(() => ({ recordShipmentFailure: vi.fn() }));
const shipPaidOrder = vi.hoisted(() => vi.fn());
const fetchOrder = vi.hoisted(() => vi.fn());
const admin = vi.hoisted(() => vi.fn());

vi.mock("../../infrastructure/persistence/paid-order-queue.repository.server", () => queue);
vi.mock("../../infrastructure/persistence/shipment.repository.server", () => shipments);
vi.mock("./ship-paid-order.server", () => ({ shipPaidOrder }));
vi.mock("../../infrastructure/shopify/order.gateway.server", () => ({ fetchOrder }));
vi.mock("../../infrastructure/shopify/product-customs.gateway.server", () => ({ findHsCodes: vi.fn() }));
vi.mock("../../shopify.server", () => ({ unauthenticated: { admin } }));

const { queuePaidOrder, shipQueuedOrders, RETRY_DELAYS_MINUTES } = await import("./paid-order-queue.server");

const SHOP = "shop.myshopify.com";
const NOW = new Date("2026-12-11T10:00:00Z");
const ORDER: ShopifyOrder = {
  id: 1001,
  name: "#1001",
  currency: "EUR",
  shipping_lines: [{ code: "tassi_economy", title: "Tassi Economy", source: "Tassi", price: "3.59" }],
  line_items: [],
};

function queued(overrides: Partial<QueuedPaidOrderRow> = {}): QueuedPaidOrderRow {
  return {
    id: 3,
    shop: SHOP,
    shopifyOrderId: "1001",
    orderName: "#1001",
    optionType: "economy",
    attempts: 1,
    runAt: NOW,
    lockedAt: NOW,
    lastError: null,
    createdAt: NOW,
    ...overrides,
  };
}

/** The queue holds these rows, claimed in order. */
function queueHolds(...rows: QueuedPaidOrderRow[]) {
  for (const row of rows) queue.claimNextPaidOrder.mockResolvedValueOnce(row);
  queue.claimNextPaidOrder.mockResolvedValue(null);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW });
  admin.mockResolvedValue({ admin: { graphql: vi.fn() } });
  fetchOrder.mockResolvedValue(ORDER);
});
afterEach(() => vi.useRealTimers());

describe("queuePaidOrder", () => {
  it("queues an order paid with a Tassi rate", async () => {
    expect(await queuePaidOrder(SHOP, ORDER)).toBe("queued");
    expect(queue.enqueuePaidOrder).toHaveBeenCalledWith({
      shop: SHOP,
      shopifyOrderId: "1001",
      orderName: "#1001",
      optionType: "economy",
    });
  });

  it("ignores other orders", async () => {
    const other = {
      ...ORDER,
      shipping_lines: [{ code: "standard", title: "Standard", source: "shopify", price: "5" }],
    };

    expect(await queuePaidOrder(SHOP, other)).toBe("not_tassi");
    expect(queue.enqueuePaidOrder).not.toHaveBeenCalled();
  });
});

describe("shipQueuedOrders", () => {
  it("ships the order read again from Shopify, then removes it", async () => {
    queueHolds(queued());
    shipPaidOrder.mockResolvedValue("shipped");

    expect(await shipQueuedOrders()).toBe(1);
    expect(fetchOrder).toHaveBeenCalledWith(expect.anything(), "1001");
    expect(shipPaidOrder).toHaveBeenCalledWith(SHOP, ORDER, expect.any(Function), { timeoutMs: 20000, maxRetries: 2 });
    expect(queue.removePaidOrder).toHaveBeenCalledWith(3);
  });

  it("removes the order on a definitive outcome", async () => {
    for (const outcome of ["rejected", "cancelled", "already_shipped", "not_tassi"]) {
      vi.clearAllMocks();
      queueHolds(queued());
      shipPaidOrder.mockResolvedValue(outcome);

      await shipQueuedOrders();

      expect(queue.removePaidOrder).toHaveBeenCalledWith(3);
      expect(queue.reschedulePaidOrder).not.toHaveBeenCalled();
    }
  });

  it("drops an order deleted from Shopify", async () => {
    queueHolds(queued());
    fetchOrder.mockResolvedValue(null);

    await shipQueuedOrders();

    expect(shipPaidOrder).not.toHaveBeenCalled();
    expect(queue.removePaidOrder).toHaveBeenCalledWith(3);
  });

  it("retries a transient failure later, waiting longer each time", async () => {
    queueHolds(queued({ attempts: 1 }), queued({ id: 4, attempts: 3 }));
    shipPaidOrder.mockResolvedValue("retry_later");

    await shipQueuedOrders();

    expect(queue.reschedulePaidOrder).toHaveBeenCalledWith(3, new Date(NOW.getTime() + 60_000), "Tassi did not answer");
    expect(queue.reschedulePaidOrder).toHaveBeenCalledWith(
      4,
      new Date(NOW.getTime() + 15 * 60_000),
      "Tassi did not answer",
    );
    expect(queue.removePaidOrder).not.toHaveBeenCalled();
  });

  it("retries when Shopify cannot be read", async () => {
    queueHolds(queued());
    fetchOrder.mockRejectedValue(new Error("Shopify unavailable"));

    await shipQueuedOrders();

    expect(queue.reschedulePaidOrder).toHaveBeenCalledWith(3, expect.any(Date), "Shopify unavailable");
  });

  it("gives up after the last delay and tells the merchant", async () => {
    queueHolds(queued({ attempts: RETRY_DELAYS_MINUTES.length + 1 }));
    shipPaidOrder.mockResolvedValue("retry_later");

    await shipQueuedOrders();

    expect(queue.removePaidOrder).toHaveBeenCalledWith(3);
    expect(shipments.recordShipmentFailure).toHaveBeenCalledWith(
      { shop: SHOP, shopifyOrderId: "1001", orderName: "#1001", optionType: "economy" },
      { error: expect.stringContaining("Retry it from the Shipments page") },
    );
  });

  it("keeps going through the queue after a failure", async () => {
    queueHolds(queued(), queued({ id: 4, shopifyOrderId: "1002" }));
    shipPaidOrder.mockResolvedValueOnce("retry_later").mockResolvedValueOnce("shipped");

    expect(await shipQueuedOrders()).toBe(2);
    expect(queue.removePaidOrder).toHaveBeenCalledWith(4);
  });
});
