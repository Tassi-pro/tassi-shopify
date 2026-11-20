/**
 * Use case: Shopify asks for shipping rates at checkout.
 *
 * Never throws: on any problem (shop not configured, Tassi unreachable,
 * destination out of zone…) it returns no rate, and the customer simply sees
 * the shop's other delivery methods.
 */
import { getCachedRates, ratesCacheKey, setCachedRates } from "../../infrastructure/cache/rates-cache.server";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import type { ShopifyRate, ShopifyRateRequest } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import type { RatesParams, RatesResponse } from "../../infrastructure/tassi/types";
import { tassiContextForShop, type ShopTassiContext } from "../shop-settings/shop-settings.server";
import { shopifyRequestToTassi, tassiRatesToShopify } from "./checkout-rates.mapper";

/** The customer is waiting: 4 s at most and no retry. */
const CHECKOUT_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 0 };

const logger = createLogger("carrier-service");

export async function quoteCheckoutRates(shop: string, request: ShopifyRateRequest): Promise<ShopifyRate[]> {
  try {
    const tassi = await tassiContextForShop(shop, CHECKOUT_TUNING);

    const mapped = shopifyRequestToTassi(request, tassi.pickupPointId);
    if ("skip" in mapped) {
      logger.info(`${shop} : aucun tarif Tassi (${mapped.skip})`);
      return [];
    }
    logger.info(`${shop} : envoyé à Tassi :`, JSON.stringify(mapped.params));

    const tassiRates = await fetchRatesWithCache(shop, tassi, mapped.params);
    const shopifyRates = tassiRatesToShopify(tassiRates.rates ?? []);
    logger.info(`${shop} : ${shopifyRates.length} tarif(s) Tassi renvoyé(s)`);

    return shopifyRates;
  } catch (error) {
    logger.warn(`${shop} : aucun tarif Tassi :`, errorMessage(error));
    return [];
  }
}

async function fetchRatesWithCache(
  shop: string,
  { client, environment }: ShopTassiContext,
  params: RatesParams,
): Promise<RatesResponse> {
  const key = ratesCacheKey(shop, environment, params);
  const cached = getCachedRates(key);
  if (cached) return cached;

  const fresh = await client.getRates(params);
  setCachedRates(key, fresh);

  return fresh;
}
