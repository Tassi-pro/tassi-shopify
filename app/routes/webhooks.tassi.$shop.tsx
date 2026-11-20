import type { ActionFunctionArgs } from "react-router";

import prisma from "../db.server";
import { decryptSecret } from "../tassi/crypto.server";
import { TassiSignatureError } from "../tassi/errors";
import { isNewerStatus, packageUpdateFromEvent } from "../tassi/tassi-events.server";
import { constructTassiEvent, type TassiEvent } from "../tassi/webhook.server";
import { syncShopifyFulfillment } from "app/tassi/fulfillment.server";

/**
 * Webhooks Tassi : un colis a changé de statut.
 *
 * Réponse 2xx : traité ou ignoré (doublon, ping, colis inconnu).
 * Réponse 400 : signature invalide. Réponse 404 : boutique inconnue.
 */
export const action = async ({ request, params }: ActionFunctionArgs) => {
  const shop = params.shop ?? "";
  const payload = await request.text(); // corps BRUT, avant tout JSON.parse

  const settings = await prisma.shopSettings.findUnique({ where: { shop } });
  if (!settings?.tassiWebhookSecretEncrypted) {
    return new Response("Boutique inconnue", { status: 404 });
  }

  // 1. Signature
  let event: TassiEvent;
  try {
    event = constructTassiEvent(
      payload,
      request.headers.get("Tassi-Signature"),
      decryptSecret(settings.tassiWebhookSecretEncrypted),
    );
  } catch (error) {
    if (error instanceof TassiSignatureError) {
      console.warn(`[tassi-webhook] ${shop} : signature refusée : ${error.message}`);
      return new Response("Signature invalide", { status: 400 });
    }
    throw error;
  }

  if (event.type === "ping") {
    console.info(`[tassi-webhook] ${shop} : ping reçu (événement ${event.id})`);
    return new Response();
  }

  // 2. Doublon ?
  const already = await prisma.tassiWebhookEvent.findUnique({
    where: { shop_eventId: { shop, eventId: event.id } },
  });
  if (already) return new Response();

  // 3. Mise à jour de l'expédition
  const update = packageUpdateFromEvent(event);
  if (update) {
    const shipment = await prisma.tassiShipment.findFirst({
      where: { shop, tassiShipmentId: update.tassiShipmentId },
    });

    if (!shipment) {
      console.info(`[tassi-webhook] ${shop} : colis ${update.tassiShipmentId} inconnu de l'app, ignoré`);
    } else if (isNewerStatus(update.happenedAt, shipment.tassiStatusAt)) {
      const updated = await prisma.tassiShipment.update({
        where: { id: shipment.id },
        data: {
          tassiStatus: update.status,
          tassiStatusAt: update.happenedAt,
          ...(update.trackingNumber ? { trackingNumber: update.trackingNumber } : {}),
        },
      });
      console.info(`[tassi-webhook] ${shop} : ${shipment.orderName} → ${update.status}`);

      // Répercussion dans Shopify. En cas d'échec : 500, l'événement n'est pas marqué traité,
      // et Tassi le renverra plus tard.
      try {
        await syncShopifyFulfillment(shop, updated, update.status, update.happenedAt);
      } catch (error) {
        console.warn(`[fulfillment] ${shop} : ${shipment.orderName} : échec, Tassi renverra l'événement :`, error);
        return new Response("Mise à jour Shopify impossible, réessayer", { status: 500 });
      }
    }
  }

  // 4. Marqué comme traité. Si deux envois identiques arrivent en même temps, l'unicité bloque le second.
  await prisma.tassiWebhookEvent.create({ data: { shop, eventId: event.id, type: event.type } }).catch(() => undefined);

  return new Response();
};
