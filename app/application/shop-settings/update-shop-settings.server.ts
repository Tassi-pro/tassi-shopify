/**
 * Use case: the merchant saves the settings form.
 *
 * 1. Local checks, without any network call.
 * 2. Checks with Tassi: the API key and the pickup point.
 * 3. Save (the key is only rewritten when the merchant typed a new one).
 * 4. Enable the Tassi rates at checkout (and detect an ineligible Shopify plan).
 * 5. Register the webhook that brings the package statuses back from Tassi.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";
import { isProductionAllowed } from "../../infrastructure/config/env.server";
import {
  findShopSettings,
  saveShopSettings,
  type ShopSettings,
} from "../../infrastructure/persistence/shop-settings.repository.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { Amount, Environment, isSecretApiKey, TassiApiError, TassiNetworkError } from "@tassi/node";

import { createLogger } from "../../infrastructure/logging/logger.server";
import { createTassiClient } from "../../infrastructure/tassi/client.server";
import { ensureCarrierService } from "../carrier-service/ensure-carrier-service.server";
import { ensureTassiWebhook, removeTassiWebhook } from "../tassi-webhook/tassi-webhook-endpoint.server";

const logger = createLogger("settings");

export interface SettingsForm {
  /** Empty means "keep the saved key". */
  apiKey: string;
  pickupPointId: number;
  environment: Environment;
  /** Fallback checkout rate as typed by the merchant. Empty means "none". */
  fallbackRate: string;
}

export type UpdateSettingsResult = { ok: true; warnings: string[] } | { ok: false; errors: string[] };

export async function updateShopSettings(
  admin: ShopifyAdmin,
  shop: string,
  form: SettingsForm,
  locale: Locale = DEFAULT_LOCALE,
): Promise<UpdateSettingsResult> {
  const newApiKey = form.apiKey.trim();
  const previous = await findShopSettings(shop);
  const apiKey = newApiKey || previous.apiKey;

  const fallbackRateCents = form.fallbackRate.trim() === "" ? null : parseAmountInput(form.fallbackRate);
  const errors = formErrors(apiKey, form, fallbackRateCents, locale);
  if (errors.length > 0 || !apiKey) return { ok: false, errors };

  const verification = await verifyWithTassi(apiKey, form, locale);
  if (!verification.ok) return verification;

  // The old webhook endpoint belongs to the other Tassi account: delete it with the old credentials, before they are replaced.
  const accountChanged =
    (newApiKey !== "" && newApiKey !== previous.apiKey) || form.environment !== previous.environment;
  if (accountChanged) await removeTassiWebhook(shop);

  await saveShopSettings(shop, {
    ...(newApiKey ? { apiKey: newApiKey } : {}),
    pickupPointId: form.pickupPointId,
    environment: form.environment,
    fallbackRateCents,
  });

  const saved = await findShopSettings(shop);
  const carrierWarning = await carrierServiceWarning(admin, shop, saved, locale);
  const webhookWarning = await ensureTassiWebhook(shop, saved, locale);
  const warnings = [
    ...verification.warnings,
    ...(carrierWarning ? [carrierWarning] : []),
    ...(webhookWarning ? [webhookWarning] : []),
  ];

  return { ok: true, warnings };
}

/** The settings are already saved: a Shopify failure becomes a warning, not a crash. */
async function carrierServiceWarning(
  admin: ShopifyAdmin,
  shop: string,
  settings: ShopSettings,
  locale: Locale,
): Promise<string | null> {
  try {
    const carrier = await ensureCarrierService(admin, shop, settings, locale);

    return carrier.ok ? null : carrier.message;
  } catch (error) {
    logger.warn(`${shop}: carrier service not updated:`, error);

    return t(locale, "settings.warning.carrier_unreachable");
  }
}

function formErrors(
  apiKey: string | null,
  form: SettingsForm,
  fallbackRateCents: number | null,
  locale: Locale,
): string[] {
  const errors: string[] = [];

  if (!apiKey) errors.push(t(locale, "settings.error.api_key_required"));
  else if (!isSecretApiKey(apiKey)) errors.push(t(locale, "settings.error.api_key_not_secret"));

  if (!Number.isInteger(form.pickupPointId) || form.pickupPointId <= 0) {
    errors.push(t(locale, "settings.error.pickup_not_number"));
  }
  if (form.fallbackRate.trim() !== "" && fallbackRateCents === null) {
    errors.push(t(locale, "settings.error.fallback_invalid"));
  }
  if (form.environment === Environment.PRODUCTION && !isProductionAllowed()) {
    errors.push(t(locale, "settings.error.production_unavailable"));
  }

  return errors;
}

/**
 * Amount typed by a merchant ("5", "5.5", "5,50") → cents.
 * null when it is not a positive amount with at most two decimals.
 */
function parseAmountInput(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "" || normalized.startsWith("-")) return null;

  try {
    return Amount.toCents(normalized);
  } catch {
    return null;
  }
}

/** Loads the pickup point with the given key: proves both are valid, and returns warnings about the point. */
async function verifyWithTassi(apiKey: string, form: SettingsForm, locale: Locale): Promise<UpdateSettingsResult> {
  try {
    const tassi = createTassiClient(apiKey, form.environment);
    const { pickup_point: point } = await tassi.pickupPoints.get(form.pickupPointId);

    return { ok: true, warnings: pickupPointWarnings(point, locale) };
  } catch (error) {
    return { ok: false, errors: [verificationErrorMessage(error, form.pickupPointId, locale)] };
  }
}

function pickupPointWarnings(point: Record<string, unknown>, locale: Locale): string[] {
  const warnings: string[] = [];

  if (point.latitude == null || point.longitude == null) {
    warnings.push(t(locale, "settings.warning.pickup_no_gps"));
  }
  if (point.serviceable === false) {
    warnings.push(t(locale, "settings.warning.pickup_not_serviceable"));
  }

  return warnings;
}

/** Turns a Tassi failure into a message the merchant can act on. */
function verificationErrorMessage(error: unknown, pickupPointId: number, locale: Locale): string {
  if (error instanceof TassiApiError && error.kind === "authentication") {
    return t(locale, "settings.error.auth");
  }
  if (error instanceof TassiApiError && (error.kind === "not_found" || error.kind === "permission")) {
    return t(locale, "settings.error.pickup_missing", { id: pickupPointId });
  }
  if (error instanceof TassiNetworkError) {
    return t(locale, "settings.error.network");
  }

  return error instanceof Error ? error.message : t(locale, "settings.error.unexpected");
}
