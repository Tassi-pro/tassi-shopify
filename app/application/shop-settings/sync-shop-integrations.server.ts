/**
 * Use case: the merchant opens the app.
 *
 * For a configured shop, makes sure Shopify (Carrier Service) and Tassi (webhook) still
 * know the app's current URL, which changes with every new tunnel in development.
 */
import { createLogger } from "../../infrastructure/logging/logger.server";
import { findShopSettings, type ShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { ensureCarrierService } from "../carrier-service/ensure-carrier-service.server";
import { ensureTassiWebhook } from "../tassi-webhook/tassi-webhook-endpoint.server";
import { isShopConfigured } from "./shop-settings.server";

const logger = createLogger("app");

/**
 * Takes the shop's settings as loaded by the caller and returns them as they stand afterwards.
 * Never throws: a failure must not prevent the app from loading; it is retried next time.
 */
export async function syncShopIntegrations(
  admin: ShopifyAdmin,
  shop: string,
  settings: ShopSettings,
): Promise<ShopSettings> {
  if (!isShopConfigured(settings)) return settings;

  try {
    await ensureCarrierService(admin, shop, settings);
    await ensureTassiWebhook(shop, settings);
  } catch (error) {
    logger.warn(`could not update the URLs for ${shop}:`, error);
  }

  return findShopSettings(shop);
}
