/**
 * Server configuration read from environment variables.
 *
 * Every process.env access of the app lives here, so the rest of the code never
 * depends on variable names.
 */

import type { TassiEnvironment } from "../../domain/tassi-environment";
import { createLogger } from "../logging/logger.server";

const logger = createLogger("config");
let warnedAboutProductionDefault = false;

/**
 * Environment given to a shop that has just installed the app.
 * Production only when this server is allowed to call it: otherwise sandbox.
 */
export function defaultTassiEnvironment(): TassiEnvironment {
  if (process.env.TASSI_DEFAULT_ENVIRONMENT !== "production") return "sandbox";
  if (isProductionAllowed()) return "production";

  if (!warnedAboutProductionDefault) {
    warnedAboutProductionDefault = true;
    logger.warn("TASSI_DEFAULT_ENVIRONMENT=production ignored: TASSI_ALLOW_PRODUCTION is not true, using sandbox.");
  }

  return "sandbox";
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
