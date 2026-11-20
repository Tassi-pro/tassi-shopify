/**
 * Tassi events already handled (TassiWebhookEvent table), used to ignore duplicates.
 */
import prisma from "../../db.server";

export async function isEventHandled(shop: string, eventId: number): Promise<boolean> {
  const event = await prisma.tassiWebhookEvent.findUnique({ where: { shop_eventId: { shop, eventId } } });

  return event !== null;
}

/**
 * Marks the event as handled. When two identical deliveries arrive at the same time,
 * the unique constraint rejects the second one: that is expected and ignored.
 */
export async function markEventHandled(shop: string, eventId: number, type: string): Promise<void> {
  await prisma.tassiWebhookEvent.create({ data: { shop, eventId, type } }).catch(() => undefined);
}
