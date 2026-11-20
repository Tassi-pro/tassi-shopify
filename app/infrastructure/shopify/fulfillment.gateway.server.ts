/**
 * Shopify Admin GraphQL calls that mark an order as shipped and add tracking events.
 */
import { assertNoUserErrors, shopifyGraphql, type UserError } from "./graphql.server";
import type { ShopifyAdmin } from "./types";

/** Shopify FulfillmentEventStatus values used by the app. */
export type FulfillmentEventStatus =
  "CARRIER_PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "ATTEMPTED_DELIVERY" | "DELIVERED" | "DELAYED" | "FAILURE";

export interface TrackingInfo {
  company: string;
  number?: string;
  url?: string;
}

/** Fulfillment orders that still have something to ship. */
const OPEN_STATUSES = new Set(["OPEN", "IN_PROGRESS"]);

const FULFILLMENT_ORDERS_QUERY = `#graphql
  query TassiFulfillmentOrders($id: ID!) {
    order(id: $id) {
      fulfillmentOrders(first: 10) {
        nodes { id status }
      }
    }
  }`;

const FULFILLMENT_CREATE_MUTATION = `#graphql
  mutation TassiFulfillmentCreate($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id }
      userErrors { field message }
    }
  }`;

const FULFILLMENT_EVENT_MUTATION = `#graphql
  mutation TassiFulfillmentEvent($event: FulfillmentEventInput!) {
    fulfillmentEventCreate(fulfillmentEvent: $event) {
      fulfillmentEvent { id }
      userErrors { field message }
    }
  }`;

/** IDs of the order's fulfillment orders that are still to be shipped. */
export async function findOpenFulfillmentOrders(admin: ShopifyAdmin, shopifyOrderId: string): Promise<string[]> {
  const { order } = await shopifyGraphql<{
    order: { fulfillmentOrders: { nodes: Array<{ id: string; status: string }> } } | null;
  }>(admin, FULFILLMENT_ORDERS_QUERY, { id: `gid://shopify/Order/${shopifyOrderId}` });

  return (order?.fulfillmentOrders.nodes ?? []).filter((fo) => OPEN_STATUSES.has(fo.status)).map((fo) => fo.id);
}

/** Ships these fulfillment orders and notifies the customer. Returns the fulfillment ID. */
export async function createFulfillment(
  admin: ShopifyAdmin,
  input: { fulfillmentOrderIds: string[]; trackingInfo: TrackingInfo },
): Promise<string | null> {
  const { fulfillmentCreate } = await shopifyGraphql<{
    fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: UserError[] };
  }>(admin, FULFILLMENT_CREATE_MUTATION, {
    fulfillment: {
      lineItemsByFulfillmentOrder: input.fulfillmentOrderIds.map((fulfillmentOrderId) => ({ fulfillmentOrderId })),
      notifyCustomer: true,
      trackingInfo: input.trackingInfo,
    },
  });
  assertNoUserErrors("La création de la livraison", fulfillmentCreate.userErrors);

  return fulfillmentCreate.fulfillment?.id ?? null;
}

/** Adds a tracking event ("in transit", "delivered"…) to the fulfillment. Requires write_fulfillments. */
export async function createFulfillmentEvent(
  admin: ShopifyAdmin,
  input: { fulfillmentId: string; status: FulfillmentEventStatus; happenedAt: Date },
): Promise<void> {
  const { fulfillmentEventCreate } = await shopifyGraphql<{
    fulfillmentEventCreate: { userErrors: UserError[] };
  }>(admin, FULFILLMENT_EVENT_MUTATION, {
    event: { fulfillmentId: input.fulfillmentId, status: input.status, happenedAt: input.happenedAt.toISOString() },
  });
  assertNoUserErrors("L'événement de suivi", fulfillmentEventCreate.userErrors);
}
