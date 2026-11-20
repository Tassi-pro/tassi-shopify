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
  findCarrierServiceByName,
  updateCarrierServiceCallback,
  type CarrierServiceMutationResult,
} from "../../infrastructure/shopify/carrier-service.gateway.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";

export type CarrierServiceResult = { ok: true; id: string } | { ok: false; message: string };

const CARRIER_NAME = "Tassi";
const CALLBACK_PATH = "/carrier-service";

const logger = createLogger("carrier-service");

/** The URL Shopify calls to get the rates (see routes/carrier-service.tsx). */
export function carrierCallbackUrl(): string {
  return `${shopifyAppUrl().replace(/\/+$/, "")}${CALLBACK_PATH}`;
}

/**
 * Does nothing when Shopify already has the right callback URL. Otherwise, in order:
 * 1. updates the service saved in the database;
 * 2. finds a "Tassi" service already in Shopify (database emptied, restored…) and updates it;
 * 3. creates a new one.
 */
export async function ensureCarrierService(admin: ShopifyAdmin, shop: string): Promise<CarrierServiceResult> {
  const { carrierServiceId, carrierCallbackUrl: savedUrl } = await findShopSettings(shop);
  const callbackUrl = carrierCallbackUrl();
  if (carrierServiceId && savedUrl === callbackUrl) return { ok: true, id: carrierServiceId };

  const existingId = carrierServiceId ?? (await findCarrierServiceByName(admin, CARRIER_NAME));
  const result = existingId
    ? await updateOrRecreate(admin, shop, existingId, callbackUrl)
    : await createCarrierService(admin, { name: CARRIER_NAME, callbackUrl });

  if (!result.ok) {
    await saveShopSettings(shop, { carrierServiceId: null, carrierCallbackUrl: null });
    return { ok: false, message: planNotEligibleMessage(result.reason) };
  }

  await saveShopSettings(shop, { carrierServiceId: result.id, carrierCallbackUrl: callbackUrl });
  logger.info(`${shop} : service ${result.id} actif (${callbackUrl})`);

  return result;
}

/** A refused update usually means the service was deleted on the Shopify side: it is recreated. */
async function updateOrRecreate(
  admin: ShopifyAdmin,
  shop: string,
  id: string,
  callbackUrl: string,
): Promise<CarrierServiceMutationResult> {
  const updated = await updateCarrierServiceCallback(admin, { id, callbackUrl });
  if (updated.ok) return updated;

  logger.warn(`${shop} : mise à jour refusée (${updated.reason}), le service est recréé`);

  return createCarrierService(admin, { name: CARRIER_NAME, callbackUrl });
}

function planNotEligibleMessage(shopifyReason: string): string {
  return (
    "Shopify n'a pas activé le calcul des frais de port Tassi au paiement. " +
    "Cette fonction demande le forfait Shopify Grow ou supérieur, ou l'option « Carrier Service » " +
    `ajoutée à votre forfait. Réponse de Shopify : ${shopifyReason}`
  );
}
