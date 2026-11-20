import type { ActionFunctionArgs } from "react-router";

import prisma from "../db.server";
import { authenticate } from "../shopify.server";

interface RedactCustomerPayload {
  orders_to_redact?: Array<number | string>;
}

/**
 * Webhooks RGPD obligatoires pour l'App Store.
 *
 * authenticate.webhook vérifie la signature et répond lui-même 401 si elle est fausse.
 *
 * Données stockées par l'app : identifiant et numéro de commande, option de livraison,
 * numéro de suivi Tassi. Aucun nom, adresse, e-mail ni téléphone : ils sont transmis à Tassi
 * à la création de l'expédition, sans être conservés ici.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // Rien à transmettre : aucune donnée personnelle du client n'est stockée par l'app.
      console.info(`[compliance] ${shop} : demande de données client, aucune donnée personnelle stockée`);
      break;

    case "CUSTOMERS_REDACT": {
      const orderIds = ((payload as RedactCustomerPayload).orders_to_redact ?? []).map(String);
      const { count } = await prisma.tassiShipment.deleteMany({
        where: { shop, shopifyOrderId: { in: orderIds } },
      });
      console.info(`[compliance] ${shop} : effacement client, ${count} expédition(s) supprimée(s)`);
      break;
    }

    case "SHOP_REDACT":
      // 48 h après la désinstallation : on efface tout ce qui concerne la boutique.
      await prisma.$transaction([
        prisma.tassiWebhookEvent.deleteMany({ where: { shop } }),
        prisma.tassiShipment.deleteMany({ where: { shop } }),
        prisma.shopSettings.deleteMany({ where: { shop } }),
        prisma.session.deleteMany({ where: { shop } }),
      ]);
      console.info(`[compliance] ${shop} : boutique effacée`);
      break;

    default:
      console.warn(`[compliance] ${shop} : sujet inattendu ${topic}`);
  }

  return new Response();
};
