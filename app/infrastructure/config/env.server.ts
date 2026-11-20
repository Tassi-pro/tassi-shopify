/**
 * Server configuration read from environment variables.
 *
 * Every process.env access of the app lives here, so the rest of the code never
 * depends on variable names.
 */
import type { TassiEnvironment } from "../../domain/tassi-environment";
import { SANDBOX_URL } from "../tassi/client.server";

/** Environment given to a shop that has just installed the app. */
export function defaultTassiEnvironment(): TassiEnvironment {
  return process.env.TASSI_DEFAULT_ENVIRONMENT === "production" ? "production" : "sandbox";
}

/** Is this server allowed to call the production API? */
export function isProductionAllowed(): boolean {
  return process.env.TASSI_ALLOW_PRODUCTION === "true";
}

/** Translates the environment chosen by the merchant into an API URL. */
export function tassiBaseUrl(environment: TassiEnvironment): string {
  if (environment === "sandbox") {
    return process.env.TASSI_SANDBOX_URL ?? SANDBOX_URL;
  }

  if (!isProductionAllowed()) {
    throw new Error("Ce serveur n'est pas autorisé à appeler l'API de production (TASSI_ALLOW_PRODUCTION).");
  }

  return requireVariable("TASSI_PRODUCTION_URL", "TASSI_PRODUCTION_URL n'est pas configurée sur le serveur.");
}

/** Base64 key used to encrypt the merchants' API keys at rest. */
export function encryptionKeyBase64(): string {
  return requireVariable(
    "TASSI_ENCRYPTION_KEY",
    "TASSI_ENCRYPTION_KEY n'est pas configurée (générer avec : openssl rand -base64 32).",
  );
}

/** Public URL of this app, as known by Shopify. */
export function shopifyAppUrl(): string {
  return requireVariable("SHOPIFY_APP_URL", "SHOPIFY_APP_URL n'est pas définie.");
}

/** Customer tracking link template, e.g. "https://track.example/{tracking_number}". Optional. */
export function trackingUrlTemplate(): string | undefined {
  return process.env.TASSI_TRACKING_URL || undefined;
}

/** Secret shared with Shopify, used to sign the calls Shopify makes to the app. */
export function shopifyApiSecret(): string {
  return process.env.SHOPIFY_API_SECRET ?? "";
}

function requireVariable(name: string, errorMessage: string): string {
  const value = process.env[name];
  if (!value) throw new Error(errorMessage);

  return value;
}
