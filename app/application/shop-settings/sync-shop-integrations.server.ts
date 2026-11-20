/**
 * Use case: the merchant opens the app.
 *
 * For a configured shop, makes sure Shopify (Carrier Service) and Tassi (webhook) still
 * know the app's current URL, which changes with every new tunnel in development.
 */
import { createLogger } from "../../infrastructure/logging/logger.server";
import { findShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { ensureCarrierService } from "../carrier-service/ensure-carrier-service.server";
import { ensureTassiWebhook } from "../tassi-webhook/tassi-webhook-endpoint.server";
import { isShopConfigured } from "./shop-settings.server";

const logger = createLogger("app");

/** Never throws: a failure must not prevent the app from loading; it is retried next time. */
export async function syncShopIntegrations(admin: ShopifyAdmin, shop: string): Promise<void> {
  try {
    if (!isShopConfigured(await findShopSettings(shop))) return;

    await ensureCarrierService(admin, shop);
    await ensureTassiWebhook(shop);
  } catch (error) {
    logger.warn(`mise à jour des adresses impossible pour ${shop} :`, error);
  }
}
