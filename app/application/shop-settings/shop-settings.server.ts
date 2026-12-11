/**
 * Read side of the shop settings: what the settings page shows, and the Tassi
 * client built from the shop's own key and environment.
 */
import { maskSecret } from "../../infrastructure/crypto/secret-cipher.server";
import { findShopSettings, type ShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import { Amount, type Environment, type TassiClient } from "@tassi/node";

import { createTassiClient, type TassiClientTuning } from "../../infrastructure/tassi/client.server";

/** Settings safe to send to the browser: the API key is masked. */
export interface ShopSettingsView {
  shop: string;
  environment: Environment;
  apiKeyMasked: string | null;
  pickupPointId: number | null;
  carrierServiceId: string | null;
  carrierCallbackUrl: string | null;
  /** Fallback checkout rate, e.g. "5.50". null: none. */
  fallbackRate: string | null;
  /** Tassi knows where to send the package statuses. */
  trackingActive: boolean;
  configured: boolean;
}

export interface ShopTassiContext {
  client: TassiClient;
  pickupPointId: number;
  environment: Environment;
  fallbackRateCents: number | null;
}

/** A shop can ship with Tassi once it has both an API key and a pickup point. */
export function isShopConfigured(settings: Pick<ShopSettings, "apiKey" | "pickupPointId">): boolean {
  return Boolean(settings.apiKey && settings.pickupPointId);
}

export async function getShopSettingsView(shop: string): Promise<ShopSettingsView> {
  const settings = await findShopSettings(shop);

  return {
    shop,
    environment: settings.environment,
    apiKeyMasked: settings.apiKey ? maskSecret(settings.apiKey) : null,
    pickupPointId: settings.pickupPointId,
    carrierServiceId: settings.carrierServiceId,
    carrierCallbackUrl: settings.carrierCallbackUrl,
    fallbackRate: settings.fallbackRateCents === null ? null : Amount.fromCents(settings.fallbackRateCents),
    trackingActive: settings.tassiWebhook !== null,
    configured: isShopConfigured(settings),
  };
}

/** Builds the shop's Tassi client. Throws when the API key or the pickup point is missing. */
export async function tassiContextForShop(shop: string, tuning: TassiClientTuning = {}): Promise<ShopTassiContext> {
  const { apiKey, pickupPointId, environment, fallbackRateCents } = await findShopSettings(shop);
  if (!apiKey || !pickupPointId)
    throw new Error(`Shop ${shop} has not configured its Tassi API key and pickup point yet.`);

  return {
    client: createTassiClient(apiKey, environment, tuning),
    pickupPointId,
    environment,
    fallbackRateCents,
  };
}
