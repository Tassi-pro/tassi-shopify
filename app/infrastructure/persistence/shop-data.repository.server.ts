/**
 * Deletion of the data the app keeps about a shop, across every table.
 */
import prisma from "../../db.server";

/** The shop's access tokens: they are no longer valid once the app is uninstalled. */
export async function deleteSessions(shop: string): Promise<void> {
  await prisma.session.deleteMany({ where: { shop } });
}

/** Erases everything the app stores about the shop, in a single transaction (GDPR shop/redact). */
export async function eraseShopData(shop: string): Promise<void> {
  await prisma.$transaction([
    prisma.tassiWebhookEvent.deleteMany({ where: { shop } }),
    prisma.queuedPaidOrder.deleteMany({ where: { shop } }),
    prisma.tassiShipment.deleteMany({ where: { shop } }),
    prisma.shopSettings.deleteMany({ where: { shop } }),
    prisma.session.deleteMany({ where: { shop } }),
  ]);
}
