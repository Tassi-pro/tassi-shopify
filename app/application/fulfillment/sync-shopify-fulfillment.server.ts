/**
 * Use case: a Tassi package moved forward → update the Shopify order.
 *
 * The first time the parcel leaves, the order is marked "shipped" (a fulfillment with
 * the Tassi tracking number). Every status after that adds a tracking event to it.
 */
import type { TassiShipment } from "@prisma/client";
import { isShipped } from "../../domain/package-status";
import { trackingUrl } from "../../domain/tracking-url";
import { trackingUrlTemplate } from "../../infrastructure/config/env.server";
import { createLogger } from "../../infrastructure/logging/logger.server";
import { recordShopifyFulfillment } from "../../infrastructure/persistence/shipment.repository.server";
import {
  createFulfillment,
  createFulfillmentEvent,
  findOpenFulfillmentOrders,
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
  shipment: TassiShipment,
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
async function markOrderShipped(admin: ShopifyAdmin, shop: string, shipment: TassiShipment): Promise<string | null> {
  const fulfillmentOrderIds = await findOpenFulfillmentOrders(admin, shipment.shopifyOrderId);
  if (fulfillmentOrderIds.length === 0) {
    logger.info(`${shop}: ${shipment.orderName} already fulfilled in Shopify, nothing to do`);
    return null;
  }

  const fulfillmentId = await createFulfillment(admin, {
    fulfillmentOrderIds,
    trackingInfo: shipment.trackingNumber
      ? {
          company: CARRIER_COMPANY,
          number: shipment.trackingNumber,
          url: trackingUrl(shipment.trackingNumber, trackingUrlTemplate()),
        }
      : { company: CARRIER_COMPANY },
  });
  if (!fulfillmentId) return null;

  await recordShopifyFulfillment(shipment.id, fulfillmentId);
  logger.info(`${shop}: ${shipment.orderName} marked as fulfilled (${fulfillmentId})`);

  return fulfillmentId;
}
