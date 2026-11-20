/**
 * Carrier Service callback: Shopify calls this URL at checkout to get the Tassi rates.
 */
import type { ActionFunctionArgs } from "react-router";

import { quoteCheckoutRates } from "../application/checkout-rates/quote-checkout-rates.server";
import { shopifyApiSecret } from "../infrastructure/config/env.server";
import { createLogger } from "../infrastructure/logging/logger.server";
import { verifyShopifyHmac } from "../infrastructure/shopify/hmac.server";
import type { ShopifyRate, ShopifyRateRequest } from "../infrastructure/shopify/types";

const logger = createLogger("carrier-service");

/** No rate means no Tassi option: the customer sees the shop's other delivery methods. */
const ratesResponse = (rates: ShopifyRate[] = []) => Response.json({ rates });

export const action = async ({ request }: ActionFunctionArgs) => {
  // The raw body is needed: the signature covers the exact bytes Shopify sent.
  const rawBody = await request.text();

  if (!verifyShopifyHmac(rawBody, request.headers.get("X-Shopify-Hmac-Sha256"), shopifyApiSecret())) {
    return new Response("Unauthorized", { status: 401 });
  }

  const shop = request.headers.get("X-Shopify-Shop-Domain");
  if (!shop) return ratesResponse();
  logger.info(`${shop} : demande de tarifs reçue`);

  const rateRequest = parseRateRequest(rawBody);
  if (!rateRequest) {
    logger.warn(`${shop} : aucun tarif Tassi : corps de la demande illisible`);
    return ratesResponse();
  }

  return ratesResponse(await quoteCheckoutRates(shop, rateRequest));
};

function parseRateRequest(rawBody: string): ShopifyRateRequest | null {
  try {
    return JSON.parse(rawBody) as ShopifyRateRequest;
  } catch {
    return null;
  }
}
