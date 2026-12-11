/**
 * Server configuration read from environment variables.
 *
 * Most of the app's variables are read here, so the rest of the code does not depend
 * on their names. The Shopify library reads its own (SHOPIFY_*, SCOPES) in shopify.server.ts.
 */

import { Environment } from "@tassi/node";

import { createLogger } from "../logging/logger.server";

const logger = createLogger("config");
let warnedAboutProductionDefault = false;

/**
 * Environment given to a shop that has just installed the app.
 * Production only when this server is allowed to call it: otherwise sandbox.
 */
export function defaultTassiEnvironment(): Environment {
  if (process.env.TASSI_DEFAULT_ENVIRONMENT !== Environment.PRODUCTION) return Environment.SANDBOX;
  if (isProductionAllowed()) return Environment.PRODUCTION;

  if (!warnedAboutProductionDefault) {
    warnedAboutProductionDefault = true;
    logger.warn("TASSI_DEFAULT_ENVIRONMENT=production ignored: TASSI_ALLOW_PRODUCTION is not true, using sandbox.");
  }

  return Environment.SANDBOX;
}

export function isProductionAllowed(): boolean {
  return process.env.TASSI_ALLOW_PRODUCTION === "true";
}

/** Development only: points the sandbox at a local API. The real URLs are part of @tassi/node. */
export function localSandboxUrl(): string | undefined {
  return process.env.TASSI_SANDBOX_URL || undefined;
}

export function encryptionKeyBase64(): string {
  return requireVariable("TASSI_ENCRYPTION_KEY", "generate one with: openssl rand -base64 32");
}

export function shopifyAppUrl(): string {
  return requireVariable("SHOPIFY_APP_URL").replace(/\/+$/, "");
}

/** Customer tracking link template, e.g. "https://track.example/{tracking_number}". Optional. */
export function trackingUrlTemplate(): string | undefined {
  return process.env.TASSI_TRACKING_URL || undefined;
}

/** Secret shared with Shopify, used to sign the calls Shopify makes to the app. */
export function shopifyApiSecret(): string {
  return process.env.SHOPIFY_API_SECRET ?? "";
}

function requireVariable(name: string, hint?: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set${hint ? ` (${hint})` : ""}.`);

  return value;
}
