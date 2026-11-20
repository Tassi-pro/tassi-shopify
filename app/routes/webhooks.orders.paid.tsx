/**
 * "Order paid" webhook: creates and confirms the Tassi shipment.
 *
 * 200: handled, nothing to do, or definitive error (recorded for the merchant).
 * 500: transient error (network, Tassi unavailable): Shopify resends the event,
 *      and the idempotency keys guarantee no duplicate is created.
 */
import type { ActionFunctionArgs } from "react-router";

import { shipPaidOrder } from "../application/orders/ship-paid-order.server";
import type { ShopifyOrder } from "../infrastructure/shopify/types";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  const outcome = await shipPaidOrder(shop, payload as ShopifyOrder);

  return outcome === "retry_later" ? new Response("Erreur passagère, réessayer", { status: 500 }) : new Response();
};
