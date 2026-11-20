import type { ActionFunctionArgs } from "react-router";

import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { removeTassiWebhook } from "app/tassi/tassi-webhook.server";

/**
 * L'app vient d'être désinstallée.
 *
 * On garde la clé API et les expéditions : si le marchand réinstalle dans les 48 h, il retrouve
 * ses réglages. L'effacement complet se fait à la réception de shop/redact.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);
  console.info(`[${topic}] ${shop} : app désinstallée`);

  // 1. Tassi ne doit plus envoyer d'événements à cette boutique.
  await removeTassiWebhook(shop);

  // 2. Shopify a supprimé le Carrier Service : à recréer si l'app est réinstallée.
  await prisma.shopSettings.updateMany({
    where: { shop },
    data: { carrierServiceId: null, carrierCallbackUrl: null },
  });

  // 3. Le jeton d'accès n'est plus valable.
  if (session) await prisma.session.deleteMany({ where: { shop } });

  return new Response();
};
