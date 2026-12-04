/**
 * Use case: a Tassi package moved forward → update the Shopify order.
 *
 * The first time the parcel leaves, the order is marked "shipped" (a fulfillment with
 * the Tassi tracking number). Every status after that adds a tracking event to it.
 */
import { isShipped } from "../../domain/package-status";
import { trackingUrl } from "../../domain/tracking-url";
import { trackingUrlTemplate } from "../../infrastructure/config/env.server";
import { createLogger } from "../../infrastructure/logging/logger.server";
import {
  recordShopifyFulfillment,
  type ShipmentRow,
} from "../../infrastructure/persistence/shipment.repository.server";
import {
  createFulfillment,
  createFulfillmentEvent,
  findOpenFulfillmentOrders,
  type TrackingInfo,
} from "../../infrastructure/shopify/fulfillment.gateway.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { unauthenticated } from "../../shopify.server";
import { fulfillmentEventStatus } from "./fulfillment-event.mapper";

const CARRIER_COMPANY = "Tassi";

const logger = createLogger("fulfillment");

/**
 * To call after each new Tassi status.
 * Throws when Shopify fails: the webhook then answers 500 and Tassi resends the event.
 */
export async function syncShopifyFulfillment(
  shop: string,
  shipment: ShipmentRow,
  packageStatus: string,
  happenedAt: Date,
): Promise<void> {
  if (!isShipped(packageStatus) && !shipment.shopifyFulfillmentId) return; // not gone yet

  const { admin } = await unauthenticated.admin(shop);

  const fulfillmentId = shipment.shopifyFulfillmentId ?? (await markOrderShipped(admin, shop, shipment));
  if (!fulfillmentId) return;

  const status = fulfillmentEventStatus(packageStatus);
  if (!status) return;

  await createFulfillmentEvent(admin, { fulfillmentId, status, happenedAt });
  logger.info(`${shop}: ${shipment.orderName} → tracking ${status}`);
}

/** Creates the fulfillment. null when the merchant already shipped everything by hand: nothing is touched. */
async function markOrderShipped(admin: ShopifyAdmin, shop: string, shipment: ShipmentRow): Promise<string | null> {
  const fulfillmentOrderIds = await findOpenFulfillmentOrders(admin, shipment.shopifyOrderId);
  if (fulfillmentOrderIds.length === 0) {
    logger.info(`${shop}: ${shipment.orderName} already fulfilled in Shopify, nothing to do`);
    return null;
  }

  const fulfillmentId = await createFulfillment(admin, {
    fulfillmentOrderIds,
    trackingInfo: trackingInfoFor(shipment.trackingNumber),
  });
  if (!fulfillmentId) return null;

  await recordShopifyFulfillment(shipment.id, fulfillmentId);
  logger.info(`${shop}: ${shipment.orderName} marked as fulfilled (${fulfillmentId})`);

  return fulfillmentId;
}

function trackingInfoFor(trackingNumber: string | null): TrackingInfo {
  if (!trackingNumber) return { company: CARRIER_COMPANY };

  return { company: CARRIER_COMPANY, number: trackingNumber, url: trackingUrl(trackingNumber, trackingUrlTemplate()) };
}
