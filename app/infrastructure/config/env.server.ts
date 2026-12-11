/**
 * Server configuration read from environment variables.
 *
 * Most of the app's variables are read here, so the rest of the code does not depend
 * on their names. The Shopify library reads its own (SHOPIFY_*, SCOPES) in shopify.server.ts.
 */

import type { TassiEnvironment } from "../../domain/tassi-environment";

/** Environment given to a shop that has just installed the app. */
export function defaultTassiEnvironment(): TassiEnvironment {
  return process.env.TASSI_DEFAULT_ENVIRONMENT === "production" ? "production" : "sandbox";
}

/** Is this server allowed to call the production API? */
export function isProductionAllowed(): boolean {
  return process.env.TASSI_ALLOW_PRODUCTION === "true";
}

/** Development only: points the sandbox at a local API. The real URLs are part of @tassi/node. */
export function localSandboxUrl(): string | undefined {
  return process.env.TASSI_SANDBOX_URL || undefined;
}

/** Base64 key used to encrypt the merchants' API keys at rest. */
export function encryptionKeyBase64(): string {
  return requireVariable(
    "TASSI_ENCRYPTION_KEY",
    "TASSI_ENCRYPTION_KEY is not set (generate one with: openssl rand -base64 32).",
  );
}

/** Public URL of this app, as known by Shopify. */
export function shopifyAppUrl(): string {
  return requireVariable("SHOPIFY_APP_URL", "SHOPIFY_APP_URL is not set.");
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
