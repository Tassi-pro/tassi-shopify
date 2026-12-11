/**
 * Use case: Shopify asks for shipping rates at checkout.
 *
 * Never throws. When Tassi does not answer in time, the merchant's fallback rate is
 * returned, if one is set. On any other problem (shop not configured, destination out
 * of zone…) no rate is returned, and the customer sees the shop's other delivery methods.
 */
import { resolveLocale, type Locale } from "../../i18n";
import { getCachedRates, ratesCacheKey, setCachedRates } from "../../infrastructure/cache/rates-cache.server";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import type { ShopifyRate, ShopifyRateRequest } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { tassiContextForShop, type ShopTassiContext } from "../shop-settings/shop-settings.server";
import { fallbackShopifyRate, shopifyRequestToTassi, tassiRatesToShopify } from "./checkout-rates.mapper";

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

  const locale = resolveLocale(request.rate.locale);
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
    const key = ratesCacheKey(shop, tassi.environment, mapped.params);
    let tassiRates = getCachedRates(key);
    if (!tassiRates) {
      tassiRates = await tassi.client.rates.get(mapped.params);
      setCachedRates(key, tassiRates);
    }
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
