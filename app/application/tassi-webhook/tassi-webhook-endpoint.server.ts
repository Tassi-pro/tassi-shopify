/**
 * Registration of the shop's webhook URL on its Tassi account, so Tassi tells the app
 * when a package changes status.
 */
import { shopifyAppUrl } from "../../infrastructure/config/env.server";
import { createLogger } from "../../infrastructure/logging/logger.server";
import {
  clearTassiWebhook,
  findShopSettings,
  saveShopSettings,
  type TassiWebhookRegistration,
} from "../../infrastructure/persistence/shop-settings.repository.server";
import type { TassiClient, TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isTassiNotFound } from "../../infrastructure/tassi/errors";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";

const ALL_EVENTS = ["*"];

/** Uninstall must finish within Shopify's webhook delay, even when Tassi is slow. */
const UNINSTALL_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 1 };

const REGISTRATION_FAILED_MESSAGE =
  "Le suivi automatique des colis n'a pas pu être activé. Réessayez en enregistrant à nouveau les réglages.";

const logger = createLogger("tassi-webhook");

/** https://<app>/webhooks/tassi/<shop>.myshopify.com (see routes/webhooks.tassi.$shop.tsx). */
export function tassiWebhookUrl(shop: string): string {
  return `${shopifyAppUrl().replace(/\/+$/, "")}/webhooks/tassi/${encodeURIComponent(shop)}`;
}

/** To call when the API key or the environment changes: the old endpoint belongs to the other account. */
export async function resetTassiWebhook(shop: string): Promise<void> {
  await clearTassiWebhook(shop);
}

/**
 * Does nothing when the registered URL is already the right one.
 * Returns a message for the merchant on failure, null otherwise. Never throws.
 */
export async function ensureTassiWebhook(shop: string): Promise<string | null> {
  const { apiKey, tassiWebhook } = await findShopSettings(shop);
  if (!apiKey) return null;

  const url = tassiWebhookUrl(shop);
  if (tassiWebhook?.url === url) return null;

  try {
    const { client } = await tassiContextForShop(shop);

    if (tassiWebhook && (await moveEndpoint(client, shop, tassiWebhook, url))) return null;
    await createEndpoint(client, shop, url);

    return null;
  } catch (error) {
    logger.warn(`${shop} : enregistrement impossible :`, error);
    return REGISTRATION_FAILED_MESSAGE;
  }
}

/**
 * Uninstall: deletes the endpoint on Tassi so it stops sending events.
 * Never throws: uninstalling must succeed even when Tassi cannot be reached.
 */
export async function removeTassiWebhook(shop: string): Promise<void> {
  const { tassiWebhook } = await findShopSettings(shop);
  if (!tassiWebhook) return;

  try {
    const { client } = await tassiContextForShop(shop, UNINSTALL_TUNING);
    await client.deleteWebhookEndpoint(tassiWebhook.id);
    logger.info(`${shop} : endpoint Tassi ${tassiWebhook.id} supprimé`);
  } catch (error) {
    // 404: already deleted. Any other error: carry on, Tassi disables the endpoint after 3 days of failures.
    if (!isTassiNotFound(error)) logger.warn(`${shop} : suppression de l'endpoint impossible :`, error);
  }

  await clearTassiWebhook(shop);
}

/**
 * The endpoint exists: only its URL changes (a new tunnel in development).
 * Returns false when Tassi no longer knows it, so a new one must be created.
 */
async function moveEndpoint(
  client: TassiClient,
  shop: string,
  endpoint: TassiWebhookRegistration,
  url: string,
): Promise<boolean> {
  try {
    await client.updateWebhookEndpoint(endpoint.id, { url, status: "enabled" });
  } catch (error) {
    if (isTassiNotFound(error)) return false;
    throw error;
  }

  await saveShopSettings(shop, { tassiWebhookUrl: url });
  logger.info(`${shop} : URL mise à jour (${url})`);

  return true;
}

async function createEndpoint(client: TassiClient, shop: string, url: string): Promise<void> {
  const { webhook_endpoint: endpoint } = await client.createWebhookEndpoint({
    url,
    description: `Shopify ${shop}`,
    enabled_events: ALL_EVENTS,
  });

  await saveShopSettings(shop, {
    tassiWebhookId: endpoint.id,
    tassiWebhookSecret: endpoint.secret,
    tassiWebhookUrl: url,
  });
  logger.info(`${shop} : endpoint Tassi ${endpoint.id} créé (${url})`);
}
