/**
 * Enregistre (ou met à jour) l'URL de webhook de la boutique sur son compte Tassi.
 */
import prisma from "../db.server";
import { encryptSecret } from "./crypto.server";
import { TassiApiError } from "./errors";
import { tassiClientForShop } from "./settings.server";

/** https://<app>/webhooks/tassi/<boutique>.myshopify.com */
export function tassiWebhookUrl(shop: string): string {
  const base = process.env.SHOPIFY_APP_URL;
  if (!base) throw new Error("SHOPIFY_APP_URL n'est pas défini.");

  return `${base.replace(/\/$/, "")}/webhooks/tassi/${encodeURIComponent(shop)}`;
}

/** À appeler quand la clé API ou l'environnement change : l'ancien endpoint appartient à l'autre compte. */
export async function resetTassiWebhook(shop: string): Promise<void> {
  await prisma.shopSettings.updateMany({
    where: { shop },
    data: { tassiWebhookId: null, tassiWebhookSecretEncrypted: null, tassiWebhookUrl: null },
  });
}

/**
 * Ne fait rien si l'URL enregistrée est déjà la bonne.
 * Renvoie un message pour le marchand en cas d'échec, sinon null.
 */
export async function ensureTassiWebhook(shop: string): Promise<string | null> {
  const settings = await prisma.shopSettings.findUnique({ where: { shop } });
  if (!settings?.apiKeyEncrypted) return null;

  const url = tassiWebhookUrl(shop);
  const registered = settings.tassiWebhookId !== null && settings.tassiWebhookSecretEncrypted !== null;
  if (registered && settings.tassiWebhookUrl === url) return null;

  try {
    const { client } = await tassiClientForShop(shop);

    // L'endpoint existe : on change seulement son URL (nouveau tunnel en dev).
    if (registered) {
      try {
        await client.updateWebhookEndpoint(settings.tassiWebhookId!, { url, status: "enabled" });
        await prisma.shopSettings.update({ where: { shop }, data: { tassiWebhookUrl: url } });
        console.info(`[tassi-webhook] ${shop} : URL mise à jour (${url})`);
        return null;
      } catch (error) {
        // Supprimé côté Tassi : on en recrée un. Toute autre erreur remonte.
        if (!(error instanceof TassiApiError && error.status === 404)) throw error;
      }
    }

    const { webhook_endpoint } = await client.createWebhookEndpoint({
      url,
      description: `Shopify ${shop}`,
      enabled_events: ["*"],
    });
    await prisma.shopSettings.update({
      where: { shop },
      data: {
        tassiWebhookId: webhook_endpoint.id,
        tassiWebhookSecretEncrypted: encryptSecret(webhook_endpoint.secret),
        tassiWebhookUrl: url,
      },
    });
    console.info(`[tassi-webhook] ${shop} : endpoint Tassi ${webhook_endpoint.id} créé (${url})`);

    return null;
  } catch (error) {
    console.warn(`[tassi-webhook] ${shop} : enregistrement impossible :`, error);
    return "Le suivi automatique des colis n'a pas pu être activé. Réessayez en enregistrant à nouveau les réglages.";
  }
}

/**
 * Désinstallation : supprime l'endpoint chez Tassi pour qu'il n'envoie plus rien.
 * Ne lance jamais d'erreur : la désinstallation doit aboutir même si Tassi est injoignable.
 */
export async function removeTassiWebhook(shop: string): Promise<void> {
  const settings = await prisma.shopSettings.findUnique({ where: { shop } });
  if (!settings?.tassiWebhookId) return;

  try {
    const { client } = await tassiClientForShop(shop, { timeoutMs: 4000, maxRetries: 1 });
    await client.deleteWebhookEndpoint(settings.tassiWebhookId);
    console.info(`[tassi-webhook] ${shop} : endpoint Tassi ${settings.tassiWebhookId} supprimé`);
  } catch (error) {
    // 404 : déjà supprimé. Autre erreur : on continue, Tassi le désactivera après 3 jours d'échecs.
    if (!(error instanceof TassiApiError && error.status === 404)) {
      console.warn(`[tassi-webhook] ${shop} : suppression de l'endpoint impossible :`, error);
    }
  }

  await resetTassiWebhook(shop);
}
