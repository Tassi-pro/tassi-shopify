/**
 * Storage of the paid orders waiting for their Tassi shipment (QueuedPaidOrder table).
 * One row per order. A worker claims a row by locking it; several app instances can
 * share the queue, each row goes to one of them.
 */
import type { QueuedPaidOrder } from "@prisma/client";

import prisma from "../../db.server";
import type { OrderRef } from "./shipment.repository.server";

/** A worker that crashed leaves its lock behind: after this delay, the row can be claimed again. */
const STALE_LOCK_SECONDS = 600;

/** Queues the order. A resent webhook for an order already queued changes nothing. */
export async function enqueuePaidOrder(order: OrderRef): Promise<void> {
  const { shop, shopifyOrderId } = order;

  await prisma.queuedPaidOrder.upsert({
    where: { shop_shopifyOrderId: { shop, shopifyOrderId } },
    create: { ...order, runAt: new Date() },
    update: {},
  });
}

/**
 * Locks the next order due and counts the attempt. Null when nothing is due.
 * Prisma stores dates in UTC in columns without time zone: compare them with the UTC clock.
 */
export async function claimNextPaidOrder(): Promise<QueuedPaidOrder | null> {
  const rows = await prisma.$queryRaw<QueuedPaidOrder[]>`
    UPDATE "QueuedPaidOrder"
    SET "lockedAt" = (NOW() AT TIME ZONE 'UTC'), "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id" FROM "QueuedPaidOrder"
      WHERE "runAt" <= (NOW() AT TIME ZONE 'UTC')
        AND ("lockedAt" IS NULL OR "lockedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(secs => ${STALE_LOCK_SECONDS}))
      ORDER BY "runAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;

  return rows[0] ?? null;
}

/** Unlocks the order and puts it back for later. */
export async function reschedulePaidOrder(id: number, runAt: Date, lastError: string): Promise<void> {
  await prisma.queuedPaidOrder.update({ where: { id }, data: { runAt, lastError, lockedAt: null } });
}

export async function removePaidOrder(id: number): Promise<void> {
  await prisma.queuedPaidOrder.deleteMany({ where: { id } });
}

/**
 * Removes the order from the queue unless a worker is shipping it right now.
 * "none": it was not queued. "removed": it was waiting. "locked": a worker has it.
 */
export async function removeIdlePaidOrder(
  shop: string,
  shopifyOrderId: string,
): Promise<"none" | "removed" | "locked"> {
  const { count } = await prisma.queuedPaidOrder.deleteMany({ where: { shop, shopifyOrderId, lockedAt: null } });
  if (count > 0) return "removed";

  const locked = await prisma.queuedPaidOrder.findUnique({ where: { shop_shopifyOrderId: { shop, shopifyOrderId } } });

  return locked ? "locked" : "none";
}

/** Deletes the queued orders of these orders (GDPR customers/redact). */
export async function deleteQueuedPaidOrders(shop: string, shopifyOrderIds: string[]): Promise<number> {
  const { count } = await prisma.queuedPaidOrder.deleteMany({
    where: { shop, shopifyOrderId: { in: shopifyOrderIds } },
  });

  return count;
}
