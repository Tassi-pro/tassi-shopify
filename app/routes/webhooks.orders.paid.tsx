/**
 * "Order paid" webhook: queues the order, a worker creates and confirms its Tassi shipment
 * (application/orders/paid-order-queue.server.ts).
 *
 * Shopify waits about 5 s for an answer: shipping happens after it.
 * 200: queued, or not a Tassi order.
 * 500: the order could not be queued: Shopify resends the event.
 */
import type { ActionFunctionArgs } from "react-router";

import { queuePaidOrder, wakePaidOrderQueue } from "../application/orders/paid-order-queue.server";
import type { ShopifyOrder } from "../infrastructure/shopify/types";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  if ((await queuePaidOrder(shop, payload as ShopifyOrder)) === "queued") wakePaidOrderQueue();

  return new Response();
};
