/**
 * Use case: Shopify asks for shipping rates at checkout.
 *
 * Never throws. When Tassi does not answer in time, the merchant's fallback rate is
 * returned, if one is set. On any other problem (shop not configured, destination out
 * of zone…) no rate is returned, and the customer sees the shop's other delivery methods.
 */
import type { Locale } from "../../i18n";
import { getCachedRates, ratesCacheKey, setCachedRates } from "../../infrastructure/cache/rates-cache.server";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import type { ShopifyRate, ShopifyRateRequest } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import type { RatesParams, RatesResponse } from "@tassi/node";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { tassiContextForShop, type ShopTassiContext } from "../shop-settings/shop-settings.server";
import {
  fallbackShopifyRate,
  rateRequestLocale,
  shopifyRequestToTassi,
  tassiRatesToShopify,
} from "./checkout-rates.mapper";

/** The customer is waiting: 4 s at most and no retry. */
const CHECKOUT_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 0 };

const logger = createLogger("carrier-service");

export async function quoteCheckoutRates(shop: string, request: ShopifyRateRequest): Promise<ShopifyRate[]> {
  let tassi: ShopTassiContext;
  try {
    tassi = await tassiContextForShop(shop, CHECKOUT_TUNING);
  } catch (error) {
    logger.warn(`${shop}: no Tassi rate:`, errorMessage(error));
    return [];
  }

  const locale = rateRequestLocale(request);
  const mapped = shopifyRequestToTassi(request, tassi.pickupPointId);
  if ("skip" in mapped) {
    logger.info(`${shop}: no Tassi rate (${mapped.skip})`);
    return [];
  }
  // No customer data in the logs: only what helps to debug a rate request.
  logger.info(
    `${shop}: rates requested for ${mapped.params.destination.country_code}, ` +
      `${request.rate.items?.length ?? 0} item(s), ${mapped.params.package.weight} kg`,
  );

  try {
    const tassiRates = await fetchRatesWithCache(shop, tassi, mapped.params);
    const shopifyRates = tassiRatesToShopify(tassiRates.rates ?? [], new Date(), locale);
    logger.info(`${shop}: ${shopifyRates.length} Tassi rate(s) returned`);

    return shopifyRates;
  } catch (error) {
    return ratesWhenTassiFailed(shop, tassi.fallbackRateCents, locale, error);
  }
}

/** Tassi slow or down: the fallback rate keeps Tassi delivery available. Any other error: no rate. */
function ratesWhenTassiFailed(
  shop: string,
  fallbackRateCents: number | null,
  locale: Locale,
  error: unknown,
): ShopifyRate[] {
  if (isTemporaryTassiFailure(error) && fallbackRateCents !== null) {
    logger.warn(`${shop}: Tassi did not respond in time, returning the fallback rate:`, errorMessage(error));
    return [fallbackShopifyRate(fallbackRateCents, locale)];
  }

  logger.warn(`${shop}: no Tassi rate:`, errorMessage(error));
  return [];
}

async function fetchRatesWithCache(
  shop: string,
  { client, environment }: ShopTassiContext,
  params: RatesParams,
): Promise<RatesResponse> {
  const key = ratesCacheKey(shop, environment, params);
  const cached = getCachedRates(key);
  if (cached) return cached;

  const fresh = await client.rates.get(params);
  setCachedRates(key, fresh);

  return fresh;
}
