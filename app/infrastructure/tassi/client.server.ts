/**
 * Builds the Tassi client (@tassi/node) for a shop.
 */
import { TassiClient, type Environment, type TassiClientOptions } from "@tassi/node";

import { isProductionAllowed, localSandboxUrl } from "../config/env.server";

/** Per-call-site tuning, e.g. a shorter timeout at checkout. */
export type TassiClientTuning = Pick<TassiClientOptions, "timeoutMs" | "maxRetries">;

const USER_AGENT_SUFFIX = "tassi-shopify";

export function createTassiClient(
  apiKey: string,
  environment: Environment,
  tuning: TassiClientTuning = {},
): TassiClient {
  if (environment === "production" && !isProductionAllowed()) {
    throw new Error("This server is not allowed to call the production API (TASSI_ALLOW_PRODUCTION).");
  }
  const options: TassiClientOptions = { apiKey, environment, userAgentSuffix: USER_AGENT_SUFFIX, ...tuning };
  const sandboxUrl = environment === "sandbox" ? localSandboxUrl() : undefined;

  // baseUrl is an internal option of @tassi/node, kept here to point the sandbox at a local API in development.
  return new TassiClient(sandboxUrl ? ({ ...options, baseUrl: sandboxUrl } as TassiClientOptions) : options);
}
