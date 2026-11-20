/**
 * Use case: the merchant saves the settings form.
 *
 * 1. Local checks, without any network call.
 * 2. Checks with Tassi: the API key and the pickup point.
 * 3. Save (the key is only rewritten when the merchant typed a new one).
 * 4. Enable the Tassi rates at checkout (and detect an ineligible Shopify plan).
 */
import type { TassiEnvironment } from "../../domain/tassi-environment";
import { isProductionAllowed, tassiBaseUrl } from "../../infrastructure/config/env.server";
import { findShopSettings, saveShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import { isSecretApiKey, TassiClient } from "../../infrastructure/tassi/client.server";
import { TassiApiError, TassiNetworkError } from "../../infrastructure/tassi/errors";
import { ensureCarrierService } from "../carrier-service/ensure-carrier-service.server";

export interface SettingsForm {
  /** Empty means "keep the saved key". */
  apiKey: string;
  pickupPointId: number;
  environment: TassiEnvironment;
}

export type UpdateSettingsResult = { ok: true; warnings: string[] } | { ok: false; errors: string[] };

export async function updateShopSettings(
  admin: ShopifyAdmin,
  shop: string,
  form: SettingsForm,
): Promise<UpdateSettingsResult> {
  const newApiKey = form.apiKey.trim();
  const apiKey = newApiKey || (await findShopSettings(shop)).apiKey;

  const errors = formErrors(apiKey, form);
  if (errors.length > 0 || !apiKey) return { ok: false, errors };

  const verification = await verifyWithTassi(apiKey, form);
  if (!verification.ok) return verification;

  await saveShopSettings(shop, {
    ...(newApiKey ? { apiKey: newApiKey } : {}),
    pickupPointId: form.pickupPointId,
    environment: form.environment,
  });

  const carrier = await ensureCarrierService(admin, shop);
  const warnings = carrier.ok ? verification.warnings : [...verification.warnings, carrier.message];

  return { ok: true, warnings };
}

function formErrors(apiKey: string | null, form: SettingsForm): string[] {
  const errors: string[] = [];

  if (!apiKey) errors.push("La clé API Tassi est obligatoire.");
  else if (!isSecretApiKey(apiKey)) errors.push("La clé API doit être une clé secrète, qui commence par tassi_sec_.");

  if (!Number.isInteger(form.pickupPointId) || form.pickupPointId <= 0) {
    errors.push("L'identifiant du point de collecte doit être un nombre.");
  }
  if (form.environment === "production" && !isProductionAllowed()) {
    errors.push("La production n'est pas encore disponible.");
  }

  return errors;
}

/** Loads the pickup point with the given key: proves both are valid, and returns warnings about the point. */
async function verifyWithTassi(apiKey: string, form: SettingsForm): Promise<UpdateSettingsResult> {
  try {
    const tassi = new TassiClient({ apiKey, baseUrl: tassiBaseUrl(form.environment) });
    const { pickup_point: point } = await tassi.getPickupPoint(form.pickupPointId);

    return { ok: true, warnings: pickupPointWarnings(point) };
  } catch (error) {
    return { ok: false, errors: [verificationErrorMessage(error, form.pickupPointId)] };
  }
}

function pickupPointWarnings(point: Record<string, unknown>): string[] {
  const warnings: string[] = [];

  if (point.latitude == null || point.longitude == null) {
    warnings.push(
      "Ce point de collecte n'a pas de coordonnées GPS : Tassi devine sa position à partir de l'adresse, ce qui peut être faux. Renseignez-les dans votre tableau de bord Tassi.",
    );
  }
  if (point.serviceable === false) {
    warnings.push("Tassi indique que ce point de collecte n'est pas desservi pour le moment.");
  }

  return warnings;
}

/** Turns a Tassi failure into a message the merchant can act on. */
function verificationErrorMessage(error: unknown, pickupPointId: number): string {
  if (error instanceof TassiApiError && error.kind === "authentication") {
    return "Tassi refuse cette clé API. Vérifiez-la dans votre tableau de bord Tassi, page Clés API.";
  }
  if (error instanceof TassiApiError && (error.kind === "not_found" || error.kind === "permission")) {
    return `Le point de collecte ${pickupPointId} n'existe pas sur ce compte Tassi.`;
  }
  if (error instanceof TassiNetworkError) {
    return "Impossible de joindre Tassi pour vérifier les réglages. Réessayez dans quelques instants.";
  }

  return error instanceof Error ? error.message : "Erreur inattendue.";
}
