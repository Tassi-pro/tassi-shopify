/**
 * Read side of the shop settings: what the settings page shows, and the Tassi
 * client built from the shop's own key and environment.
 */
import { fromCents } from "../../domain/money";
import type { TassiEnvironment } from "../../domain/tassi-environment";
import { tassiBaseUrl } from "../../infrastructure/config/env.server";
import { maskSecret } from "../../infrastructure/crypto/secret-cipher.server";
import { findShopSettings, type ShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import { TassiClient, type TassiClientTuning } from "../../infrastructure/tassi/client.server";

/** Settings safe to send to the browser: the API key is masked. */
export interface ShopSettingsView {
  shop: string;
  environment: TassiEnvironment;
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
  environment: TassiEnvironment;
  fallbackRateCents: number | null;
}

/** The shop has not entered its API key or its pickup point yet. */
export class ShopNotConfiguredError extends Error {
  constructor(shop: string) {
    super(`La boutique ${shop} n'a pas encore configuré sa clé API Tassi et son point de collecte.`);
    this.name = "ShopNotConfiguredError";
  }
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
    fallbackRate: settings.fallbackRateCents === null ? null : fromCents(settings.fallbackRateCents),
    trackingActive: settings.tassiWebhook !== null,
    configured: isShopConfigured(settings),
  };
}

/** Builds the shop's Tassi client. Throws ShopNotConfiguredError when settings are missing. */
export async function tassiContextForShop(shop: string, tuning: TassiClientTuning = {}): Promise<ShopTassiContext> {
  const { apiKey, pickupPointId, environment, fallbackRateCents } = await findShopSettings(shop);
  if (!apiKey || !pickupPointId) throw new ShopNotConfiguredError(shop);

  return {
    client: new TassiClient({ apiKey, baseUrl: tassiBaseUrl(environment), ...tuning }),
    pickupPointId,
    environment,
    fallbackRateCents,
  };
}
