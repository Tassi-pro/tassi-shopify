/**
 * "Order cancelled" webhook: cancels the Tassi shipment while the parcel has not left.
 *
 * 200: handled, nothing to cancel, or definitive refusal (shown to the merchant).
 * 500: transient error (network, Tassi unavailable): Shopify resends the event.
 */
import type { ActionFunctionArgs } from "react-router";

import { cancelOrderShipment } from "../application/orders/cancel-order-shipment.server";
import type { ShopifyOrder } from "../infrastructure/shopify/types";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  const outcome = await cancelOrderShipment(shop, payload as ShopifyOrder);

  return outcome === "retry_later" ? new Response("Erreur passagère, réessayer", { status: 500 }) : new Response();
};
