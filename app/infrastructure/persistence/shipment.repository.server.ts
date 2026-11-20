/**
 * Storage of the Tassi shipment created for each Shopify order (TassiShipment table).
 * One row per order: it is created on the first attempt and updated on the next ones.
 */
import prisma from "../../db.server";
import type { DeliveryOptionType } from "../../domain/delivery-option";

export type ShipmentStatus = "confirmed" | "failed";

export interface ShipmentRecord {
  status: ShipmentStatus;
  tassiShipmentId?: number;
  trackingNumber?: string;
  /** Message shown to the merchant; null clears a previous error. */
  error?: string | null;
}

export interface OrderRef {
  shop: string;
  shopifyOrderId: string;
  orderName: string;
  optionType: DeliveryOptionType;
}

export async function findShipment(shop: string, shopifyOrderId: string) {
  return prisma.tassiShipment.findUnique({ where: { shop_shopifyOrderId: { shop, shopifyOrderId } } });
}

/** Saves (or updates) the outcome for this order. */
export async function recordShipment(order: OrderRef, record: ShipmentRecord): Promise<void> {
  const { shop, shopifyOrderId } = order;

  await prisma.tassiShipment.upsert({
    where: { shop_shopifyOrderId: { shop, shopifyOrderId } },
    create: { ...order, ...record },
    update: record,
  });
}
