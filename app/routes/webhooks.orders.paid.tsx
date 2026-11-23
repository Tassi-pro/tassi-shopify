/**
 * "Order paid" webhook: creates and confirms the Tassi shipment.
 *
 * 200: handled, nothing to do, or definitive error (recorded for the merchant).
 * 500: transient error (network, Tassi unavailable): Shopify resends the event,
 *      and the idempotency keys guarantee no duplicate is created.
 */
import type { ActionFunctionArgs } from "react-router";

import { shipPaidOrder } from "../application/orders/ship-paid-order.server";
import { findHsCodes } from "../infrastructure/shopify/product-customs.gateway.server";
import type { ShopifyOrder } from "../infrastructure/shopify/types";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, admin } = await authenticate.webhook(request);

  // No admin context when the shop has no session left: the shipment goes without HS codes.
  const outcome = await shipPaidOrder(
    shop,
    payload as ShopifyOrder,
    admin ? (variantIds) => findHsCodes(admin, variantIds) : undefined,
  );

  return outcome === "retry_later" ? new Response("Erreur passagère, réessayer", { status: 500 }) : new Response();
};
