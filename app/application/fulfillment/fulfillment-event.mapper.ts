/**
 * Tassi package status → Shopify tracking event shown to the customer.
 */
import type { FulfillmentEventStatus } from "../../infrastructure/shopify/fulfillment.gateway.server";

const EVENT_STATUS_BY_PACKAGE_STATUS: Record<string, FulfillmentEventStatus> = {
  picked_up: "CARRIER_PICKED_UP",
  in_transit: "IN_TRANSIT",
  out_for_delivery: "OUT_FOR_DELIVERY",
  delivery_attempted: "ATTEMPTED_DELIVERY",
  delivered: "DELIVERED",
  confirm_delivered: "DELIVERED",
  exception: "DELAYED",
  returned: "FAILURE",
};

/** null: nothing to publish for this status. */
export function fulfillmentEventStatus(packageStatus: string): FulfillmentEventStatus | null {
  return EVENT_STATUS_BY_PACKAGE_STATUS[packageStatus] ?? null;
}
