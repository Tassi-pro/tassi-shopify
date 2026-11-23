/**
 * Reads a Shopify order again, in the same shape as the orders/paid webhook payload,
 * so a failed shipment can be retried once the merchant has fixed the order.
 */
import { weightToGrams } from "../../domain/weight";
import { shopifyGraphql } from "./graphql.server";
import type { ShopifyAdmin, ShopifyOrder } from "./types";

const ORDER_QUERY = `#graphql
  query TassiOrder($id: ID!) {
    order(id: $id) {
      legacyResourceId
      name
      email
      phone
      currencyCode
      cancelledAt
      shippingLines(first: 5) {
        nodes { code title source }
      }
      shippingAddress {
        firstName lastName address1 address2 city zip countryCodeV2 phone latitude longitude
      }
      lineItems(first: 100) {
        nodes {
          title
          currentQuantity
          requiresShipping
          originalUnitPriceSet { shopMoney { amount } }
          variant {
            legacyResourceId
            inventoryItem { measurement { weight { unit value } } }
          }
        }
      }
    }
  }`;

interface OrderNode {
  legacyResourceId: string;
  name: string;
  email: string | null;
  phone: string | null;
  currencyCode: string;
  cancelledAt: string | null;
  shippingLines: { nodes: Array<{ code: string | null; title: string | null; source: string | null }> };
  shippingAddress: {
    firstName: string | null;
    lastName: string | null;
    address1: string | null;
    address2: string | null;
    city: string | null;
    zip: string | null;
    countryCodeV2: string | null;
    phone: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  lineItems: {
    nodes: Array<{
      title: string;
      currentQuantity: number;
      requiresShipping: boolean;
      originalUnitPriceSet: { shopMoney: { amount: string } };
      variant: {
        legacyResourceId: string;
        inventoryItem: { measurement: { weight: { unit: string; value: number } | null } } | null;
      } | null;
    }>;
  };
}

/** null when the order no longer exists. */
export async function fetchOrder(admin: ShopifyAdmin, shopifyOrderId: string): Promise<ShopifyOrder | null> {
  const { order } = await shopifyGraphql<{ order: OrderNode | null }>(admin, ORDER_QUERY, {
    id: `gid://shopify/Order/${shopifyOrderId}`,
  });

  return order ? toWebhookShape(order) : null;
}

function toWebhookShape(order: OrderNode): ShopifyOrder {
  const address = order.shippingAddress;

  return {
    id: order.legacyResourceId,
    name: order.name,
    email: order.email,
    phone: order.phone,
    currency: order.currencyCode,
    cancelled_at: order.cancelledAt,
    shipping_lines: order.shippingLines.nodes,
    shipping_address: address && {
      first_name: address.firstName,
      last_name: address.lastName,
      address1: address.address1,
      address2: address.address2,
      city: address.city,
      zip: address.zip,
      country_code: address.countryCodeV2,
      phone: address.phone,
      latitude: address.latitude,
      longitude: address.longitude,
    },
    // currentQuantity: items removed by an order edit are no longer shipped.
    line_items: order.lineItems.nodes.map((item) => ({
      variant_id: item.variant?.legacyResourceId ?? null,
      title: item.title,
      quantity: item.currentQuantity,
      grams: weightToGrams(item.variant?.inventoryItem?.measurement.weight),
      price: item.originalUnitPriceSet.shopMoney.amount,
      requires_shipping: item.requiresShipping,
    })),
  };
}
