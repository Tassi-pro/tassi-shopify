/**
 * Builds the Tassi client (@tassi/node) for a shop.
 */
import { Environment, TassiClient, type TassiClientOptions } from "@tassi/node";

import pkg from "../../../package.json";
import { isProductionAllowed, localSandboxUrl } from "../config/env.server";

/** Per-call-site tuning, e.g. a shorter timeout at checkout. */
export type TassiClientTuning = Pick<TassiClientOptions, "timeoutMs" | "maxRetries">;

export function createTassiClient(
  apiKey: string,
  environment: Environment,
  tuning: TassiClientTuning = {},
): TassiClient {
  if (environment === Environment.PRODUCTION && !isProductionAllowed()) {
    throw new Error("This server is not allowed to call the production API (TASSI_ALLOW_PRODUCTION).");
  }
  const options: TassiClientOptions = {
    apiKey,
    environment,
    userAgentSuffix: `tassi-shopify/${pkg.version}`,
    ...tuning,
  };
  const sandboxUrl = environment === Environment.SANDBOX ? localSandboxUrl() : undefined;

  // baseUrl is an internal option of @tassi/node, kept here to point the sandbox at a local API in development.
  return new TassiClient(sandboxUrl ? ({ ...options, baseUrl: sandboxUrl } as TassiClientOptions) : options);
}
