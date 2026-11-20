import type { ActionFunctionArgs } from "react-router";

import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { findOption, idempotencyKeyForOrder, type OptionType } from "../tassi/client.server";
import { TassiApiError, TassiNetworkError } from "../tassi/errors";
import { orderToShipmentParams, tassiOptionFromOrder, type ShopifyOrder } from "../tassi/orders.server";
import { tassiClientForShop } from "../tassi/settings.server";

/** Enregistre (ou met à jour) le résultat pour cette commande. */
async function record(
  shop: string,
  order: ShopifyOrder,
  optionType: OptionType,
  data: { status: "confirmed" | "failed"; tassiShipmentId?: number; trackingNumber?: string; error?: string | null },
): Promise<void> {
  const shopifyOrderId = String(order.id);
  await prisma.tassiShipment.upsert({
    where: { shop_shopifyOrderId: { shop, shopifyOrderId } },
    create: { shop, shopifyOrderId, orderName: order.name, optionType, ...data },
    update: data,
  });
}

/**
 * Webhook « commande payée » : crée et confirme l'expédition Tassi.
 *
 * Réponse 200 : traité, ou rien à faire, ou erreur définitive (enregistrée pour le marchand).
 * Réponse 500 : erreur passagère (réseau, Tassi indisponible) : Shopify renverra l'événement,
 * et les clés d'idempotence garantissent qu'on ne crée pas de doublon.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);
  const order = payload as ShopifyOrder;

  // 1. Une commande Tassi ?
  const optionType = tassiOptionFromOrder(order);
  if (!optionType) return new Response();

  // 2. Déjà traitée ? (Shopify peut envoyer le même événement plusieurs fois)
  const existing = await prisma.tassiShipment.findUnique({
    where: { shop_shopifyOrderId: { shop, shopifyOrderId: String(order.id) } },
  });
  if (existing?.status === "confirmed") {
    console.info(`[orders/paid] ${shop} : ${order.name} déjà expédiée (Tassi ${existing.tassiShipmentId}), ignorée`);
    return new Response();
  }

  try {
    const { client, pickupPointId } = await tassiClientForShop(shop, { timeoutMs: 4000, maxRetries: 1 });

    // 3. Traduction de la commande
    const mapped = orderToShipmentParams(order, pickupPointId);
    if ("problems" in mapped) {
      await record(shop, order, optionType, { status: "failed", error: mapped.problems.join(" ") });
      console.warn(`[orders/paid] ${shop} : ${order.name} non expédiée : ${mapped.problems.join(" ")}`);
      return new Response();
    }

    // 4. Création, puis confirmation de l'option choisie par le client
    const orderRef = String(order.id);
    const created = await client.createShipment(mapped.params, {
      idempotencyKey: idempotencyKeyForOrder(orderRef, "create"),
    });
    const option = findOption(created, optionType);
    if (!option) {
      const error = `L'option ${optionType} n'est plus proposée par Tassi pour cette adresse.`;
      await record(shop, order, optionType, { status: "failed", tassiShipmentId: created.shipment.id, error });
      console.warn(`[orders/paid] ${shop} : ${order.name} : ${error}`);
      return new Response();
    }
    await client.confirmShipment(option.route.id, idempotencyKeyForOrder(orderRef, "confirm"));

    // 5. Succès
    await record(shop, order, optionType, {
      status: "confirmed",
      tassiShipmentId: created.shipment.id,
      trackingNumber: created.shipment.tracking_number,
      error: null,
    });
    console.info(
      `[orders/paid] ${shop} : ${order.name} → expédition Tassi ${created.shipment.id} confirmée (${optionType})`,
    );

    return new Response();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const temporary =
      error instanceof TassiNetworkError ||
      (error instanceof TassiApiError && ["server", "rate_limit", "idempotency"].includes(error.kind));

    await record(shop, order, optionType, { status: "failed", error: message });
    console.warn(`[orders/paid] ${shop} : ${order.name} : échec ${temporary ? "passager" : "définitif"} : ${message}`);

    return temporary ? new Response("Erreur passagère, réessayer", { status: 500 }) : new Response();
  }
};
