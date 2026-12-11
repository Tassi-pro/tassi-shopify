/**
 * Storage of the Tassi shipment created for each Shopify order (TassiShipment table).
 * One row per order: it is created on the first attempt and updated on the next ones.
 */
import { Prisma, type TassiShipment } from "@prisma/client";

import prisma from "../../db.server";
import type { DeliveryOptionType } from "../../domain/delivery-option";

export type ShipmentRow = TassiShipment;

/**
 * confirmed: created and paid on Tassi. failed: Tassi refused it, or the app gave up.
 * pending: Tassi was unreachable, the queue retries by itself. cancelled: the order was cancelled in Shopify.
 */
export type ShipmentStatus = "confirmed" | "pending" | "failed" | "cancelled";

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

/** Statuses a failure must never overwrite: a concurrent delivery of the same order may have shipped it. */
const FINAL_STATUSES: ShipmentStatus[] = ["confirmed", "cancelled"];

/** Records a definitive failure for this order, unless it is already confirmed or cancelled. */
export async function recordShipmentFailure(
  order: OrderRef,
  details: { error: string; tassiShipmentId?: number | null },
): Promise<void> {
  await recordUnsettled(order, "failed", details);
}

/** Records that Tassi was unreachable and the queue will retry, unless the order is already confirmed or cancelled. */
export async function recordShipmentRetrying(order: OrderRef, details: { error: string }): Promise<void> {
  await recordUnsettled(order, "pending", details);
}

async function recordUnsettled(
  order: OrderRef,
  status: "failed" | "pending",
  details: { error: string; tassiShipmentId?: number | null },
): Promise<void> {
  const { shop, shopifyOrderId } = order;
  const { count } = await prisma.tassiShipment.updateMany({
    where: { shop, shopifyOrderId, status: { notIn: FINAL_STATUSES } },
    data: { status, ...details },
  });
  if (count > 0) return;

  try {
    await prisma.tassiShipment.create({ data: { ...order, status, ...details } });
  } catch (error) {
    // The row exists and is final: keep it.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
  }
}

/** The shipment with this ID, only if it belongs to the shop. */
export async function findShopShipment(shop: string, id: number): Promise<ShipmentRow | null> {
  return prisma.tassiShipment.findFirst({ where: { id, shop } });
}

/** A retry needs new idempotency keys: Tassi would replay the old error for 24 h. Returns the new attempt. */
export async function startNewAttempt(id: number): Promise<number> {
  const { attempt } = await prisma.tassiShipment.update({ where: { id }, data: { attempt: { increment: 1 } } });

  return attempt;
}

/**
 * The previous Tassi shipment ended before pickup (refused by the carrier…): the row goes back
 * to "failed", forgets the old Tassi shipment, and starts a new attempt so a new shipment can be created.
 */
export async function startOverWithNewShipment(id: number): Promise<number> {
  const { attempt } = await prisma.tassiShipment.update({
    where: { id },
    data: {
      status: "failed",
      // Detached from the old Tassi shipment: its late events (e.g. "cancelled") must not reach the new one.
      tassiShipmentId: null,
      trackingNumber: null,
      tassiStatus: null,
      tassiStatusAt: null,
      error: null,
      attempt: { increment: 1 },
    },
  });

  return attempt;
}

/** The order was cancelled and the Tassi shipment with it: the funds are released. */
export async function recordShipmentCancelled(id: number): Promise<void> {
  await prisma.tassiShipment.update({ where: { id }, data: { status: "cancelled", error: null } });
}

/** Keeps the shipment as it is, with a message for the merchant (e.g. a refused cancellation). */
export async function recordShipmentError(id: number, error: string): Promise<void> {
  await prisma.tassiShipment.update({ where: { id }, data: { error } });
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

export interface ShipmentStatusCount {
  status: string;
  tassiStatus: string | null;
  count: number;
}

/** Number of the shop's shipments for each (status, Tassi status) pair. */
export async function countShipmentsByStatus(shop: string): Promise<ShipmentStatusCount[]> {
  const groups = await prisma.tassiShipment.groupBy({
    by: ["status", "tassiStatus"],
    where: { shop },
    _count: { _all: true },
  });

  return groups.map((group) => ({ status: group.status, tassiStatus: group.tassiStatus, count: group._count._all }));
}
