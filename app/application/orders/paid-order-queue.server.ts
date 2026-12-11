/**
 * Paid orders are shipped in the background.
 *
 * Shopify gives a webhook about 5 s to answer, and creating a Tassi shipment can take
 * longer (HS codes, rates, creation, confirmation). The webhook only queues the order;
 * a worker in each app instance ships it, and retries a transient failure later.
 *
 * The worker reads the order again from Shopify, so a cancellation or a fix made in
 * the meantime is taken into account.
 */
import type { OptionType } from "@tassi/node";

import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import {
  claimNextPaidOrder,
  enqueuePaidOrder,
  removePaidOrder,
  reschedulePaidOrder,
} from "../../infrastructure/persistence/paid-order-queue.repository.server";
import type { QueuedPaidOrder } from "@prisma/client";
import { recordShipmentFailure } from "../../infrastructure/persistence/shipment.repository.server";
import { fetchOrder } from "../../infrastructure/shopify/order.gateway.server";
import { findHsCodes } from "../../infrastructure/shopify/product-customs.gateway.server";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import { unauthenticated } from "../../shopify.server";
import { tassiOptionFromOrder } from "./order-shipment.mapper";
import { shipPaidOrder } from "./ship-paid-order.server";

/** Wait before each new attempt after a transient failure; past the last one, the order is given up. */
export const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 180, 720];

/** The queue answers no one: time for a slow Tassi, and a few retries. */
const QUEUE_TUNING: TassiClientTuning = { timeoutMs: 20000, maxRetries: 2 };

const POLL_INTERVAL_MS = 30_000;
/** Orders shipped in one pass, so a long queue never blocks the process. */
const MAX_ORDERS_PER_PASS = 50;

const GIVEN_UP_MESSAGE =
  "Tassi could not be reached for several hours: the shipment was not created. Retry it from the Shipments page.";

const logger = createLogger("orders/queue");

/** Queues a paid order that uses a Tassi rate. Other orders are ignored. */
export async function queuePaidOrder(shop: string, order: ShopifyOrder): Promise<"queued" | "not_tassi"> {
  const optionType = tassiOptionFromOrder(order);
  if (!optionType) return "not_tassi";

  await enqueuePaidOrder({ shop, shopifyOrderId: String(order.id), orderName: order.name, optionType });
  logger.info(`${shop}: ${order.name} queued`);

  return "queued";
}

/** Ships the orders that are due. Returns how many were handled. */
export async function shipQueuedOrders(): Promise<number> {
  let handled = 0;

  while (handled < MAX_ORDERS_PER_PASS) {
    const queued = await claimNextPaidOrder();
    if (!queued) break;

    await shipQueuedOrder(queued);
    handled++;
  }

  return handled;
}

async function shipQueuedOrder(queued: QueuedPaidOrder): Promise<void> {
  const { shop, orderName } = queued;

  try {
    // No HTTP request here: the shop's offline session gives access to its Admin API.
    const { admin } = await unauthenticated.admin(shop);
    const order = await fetchOrder(admin, queued.shopifyOrderId);
    if (!order) {
      logger.info(`${shop}: ${orderName} no longer exists in Shopify, dropped from the queue`);
      await removePaidOrder(queued.id);
      return;
    }

    const outcome = await shipPaidOrder(shop, order, (variantIds) => findHsCodes(admin, variantIds), QUEUE_TUNING);
    if (outcome === "retry_later") {
      await retryLater(queued, "Tassi did not answer");
      return;
    }
    await removePaidOrder(queued.id);
  } catch (error) {
    await retryLater(queued, errorMessage(error));
  }
}

async function retryLater(queued: QueuedPaidOrder, reason: string): Promise<void> {
  const { shop, orderName, attempts } = queued;
  const delayMinutes = RETRY_DELAYS_MINUTES.at(attempts - 1);

  if (delayMinutes === undefined) {
    await removePaidOrder(queued.id);
    await recordShipmentFailure(
      {
        shop,
        shopifyOrderId: queued.shopifyOrderId,
        orderName,
        optionType: queued.optionType as OptionType,
      },
      { error: GIVEN_UP_MESSAGE },
    );
    logger.warn(`${shop}: ${orderName}: given up after ${attempts} attempts (${reason})`);
    return;
  }

  await reschedulePaidOrder(queued.id, new Date(Date.now() + delayMinutes * 60_000), reason);
  logger.warn(`${shop}: ${orderName}: attempt ${attempts} failed (${reason}), next one in ${delayMinutes} min`);
}

// One pass at a time per process; a wake-up during a pass is served by that pass or the next poll.
let passRunning = false;

/** Starts a pass now, without waiting for it. Called right after a webhook queues an order. */
export function wakePaidOrderQueue(): void {
  if (passRunning) return;

  passRunning = true;
  shipQueuedOrders()
    .catch((error) => logger.warn("queue pass failed:", errorMessage(error)))
    .finally(() => {
      passRunning = false;
    });
}

const started = Symbol.for("tassi.paidOrderQueue.started");

/** Polls the queue for retries that come due. Safe to call more than once (dev server reloads). */
export function startPaidOrderQueue(): void {
  const registry = globalThis as typeof globalThis & { [started]?: boolean };
  if (registry[started]) return;

  registry[started] = true;
  setInterval(wakePaidOrderQueue, POLL_INTERVAL_MS).unref();
  wakePaidOrderQueue();
}
