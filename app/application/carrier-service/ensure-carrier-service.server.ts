/**
 * Declares the Tassi Carrier Service to Shopify: this is what makes the Tassi
 * rates appear at checkout.
 *
 * Shopify refuses the creation when the shop's plan does not allow it
 * (Basic, Starter…). A clear message for the merchant is returned instead.
 */
import { shopifyAppUrl } from "../../infrastructure/config/env.server";
import { createLogger } from "../../infrastructure/logging/logger.server";
import { findShopSettings, saveShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import {
  createCarrierService,
  updateCarrierServiceCallback,
} from "../../infrastructure/shopify/carrier-service.gateway.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { isShopConfigured } from "../shop-settings/shop-settings.server";

export type CarrierServiceResult = { ok: true; id: string } | { ok: false; message: string };

const CARRIER_NAME = "Tassi";
const CALLBACK_PATH = "/carrier-service";

const logger = createLogger("carrier-service");

/** The URL Shopify calls to get the rates (see routes/carrier-service.tsx). */
export function carrierCallbackUrl(): string {
  return `${shopifyAppUrl().replace(/\/+$/, "")}${CALLBACK_PATH}`;
}

/**
 * Creates the shop's Carrier Service, or updates its URL when it has changed.
 * Does nothing when everything is already up to date, so it can be called often.
 */
export async function ensureCarrierService(admin: ShopifyAdmin, shop: string): Promise<CarrierServiceResult> {
  const { carrierServiceId, carrierCallbackUrl: savedUrl } = await findShopSettings(shop);
  const callbackUrl = carrierCallbackUrl();

  // Already declared with the right URL: nothing to do.
  if (carrierServiceId && savedUrl === callbackUrl) {
    return { ok: true, id: carrierServiceId };
  }

  // Already declared, but the URL changed (new tunnel, new hosting): update it.
  if (carrierServiceId) {
    const updated = await updateCarrierServiceCallback(admin, { id: carrierServiceId, callbackUrl });
    if (updated.ok) {
      await saveShopSettings(shop, { carrierCallbackUrl: callbackUrl });
      return updated;
    }
    // Otherwise the service was most likely deleted on the Shopify side: it is recreated below.
  }

  const created = await createCarrierService(admin, { name: CARRIER_NAME, callbackUrl });
  if (!created.ok) {
    await saveShopSettings(shop, { carrierServiceId: null, carrierCallbackUrl: null });
    return { ok: false, message: planNotEligibleMessage(created.reason) };
  }

  await saveShopSettings(shop, { carrierServiceId: created.id, carrierCallbackUrl: callbackUrl });

  return created;
}

/**
 * Keeps the callback URL Shopify knows in sync, for shops that are already configured.
 * Never throws: a failure must not prevent the app from loading; it is retried next time.
 */
export async function syncCarrierService(admin: ShopifyAdmin, shop: string): Promise<void> {
  try {
    if (!isShopConfigured(await findShopSettings(shop))) return;
    await ensureCarrierService(admin, shop);
  } catch (error) {
    logger.warn(`mise à jour de l'adresse impossible pour ${shop} :`, error);
  }
}

function planNotEligibleMessage(shopifyReason: string): string {
  return (
    "Shopify n'a pas activé le calcul des frais de port Tassi au paiement. " +
    "Cette fonction demande le forfait Shopify Grow ou supérieur, ou l'option « Carrier Service » " +
    `ajoutée à votre forfait. Réponse de Shopify : ${shopifyReason}`
  );
}
