/**
 * Storage of the Tassi shipment created for each Shopify order (TassiShipment table).
 * One row per order: it is created on the first attempt and updated on the next ones.
 */
import type { TassiShipment } from "@prisma/client";

import prisma from "../../db.server";
import type { DeliveryOptionType } from "../../domain/delivery-option";

export type ShipmentRow = TassiShipment;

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

export async function findShipmentByTassiId(shop: string, tassiShipmentId: number): Promise<ShipmentRow | null> {
  return prisma.tassiShipment.findFirst({ where: { shop, tassiShipmentId } });
}

/** The shop's most recent shipments first. */
export async function listRecentShipments(shop: string, limit: number): Promise<ShipmentRow[]> {
  return prisma.tassiShipment.findMany({ where: { shop }, orderBy: { createdAt: "desc" }, take: limit });
}

/** Records the latest status sent by Tassi. The tracking number is only replaced when one is given. */
export async function recordTassiStatus(
  id: number,
  update: { status: string; happenedAt: Date; trackingNumber: string | null },
): Promise<ShipmentRow> {
  return prisma.tassiShipment.update({
    where: { id },
    data: {
      tassiStatus: update.status,
      tassiStatusAt: update.happenedAt,
      ...(update.trackingNumber ? { trackingNumber: update.trackingNumber } : {}),
    },
  });
}

export async function recordShopifyFulfillment(id: number, shopifyFulfillmentId: string): Promise<void> {
  await prisma.tassiShipment.update({ where: { id }, data: { shopifyFulfillmentId } });
}

/** Deletes the shipments of these orders (GDPR customers/redact). Returns how many were deleted. */
export async function deleteShipmentsForOrders(shop: string, shopifyOrderIds: string[]): Promise<number> {
  const { count } = await prisma.tassiShipment.deleteMany({ where: { shop, shopifyOrderId: { in: shopifyOrderIds } } });

  return count;
}
