/**
 * Translation between the Shopify Carrier Service format and the Tassi rates format.
 */
import { DEFAULT_LOCALE, hasMessage, t, type Locale } from "../../i18n";
import { toServiceCode } from "../../domain/delivery-option";
import { joinNonBlank } from "../../domain/text";
import { gramsToParcelKg, totalShippableGrams } from "../../domain/weight";
import type { ShopifyRate, ShopifyRateRequest } from "../../infrastructure/shopify/types";
import { Amount, Currency, OptionType, type Rate, type RatesParams } from "@tassi/node";

const FALLBACK_OPTION = OptionType.STANDARD;
/** Shopify shows a delivery window: from the Tassi estimate to a couple of days later. */
const DELIVERY_WINDOW_EXTRA_DAYS = 2;

type RatesRequestMapping = { params: RatesParams } | { skip: string };

// ─── Shopify → Tassi ────────────────────────────────────────────────────────

/**
 * Builds the getRates parameters from the Shopify request,
 * or explains why Tassi cannot serve it.
 */
export function shopifyRequestToTassi(request: ShopifyRateRequest, pickupPointId: number): RatesRequestMapping {
  const { rate } = request;

  if (rate.currency?.toUpperCase() !== Currency.EUR) {
    return { skip: `currency ${rate.currency}: Tassi only bills in euros` };
  }
  const country = rate.destination?.country?.toUpperCase();
  if (!country) {
    return { skip: "missing destination country" };
  }
  const weight = gramsToParcelKg(totalShippableGrams(rate.items ?? []));
  if (weight <= 0) {
    return { skip: "zero weight: set the product weights in Shopify" };
  }

  const { city, postal_code, address1, address2 } = rate.destination;
  const address = joinNonBlank([address1, address2]);

  return {
    params: {
      pickup_point_id: pickupPointId,
      destination: {
        country_code: country,
        ...(city ? { city } : {}),
        ...(postal_code ? { postal_code } : {}),
        ...(address ? { address } : {}),
      },
      package: { weight },
    },
  };
}

// ─── Tassi → Shopify ────────────────────────────────────────────────────────

/**
 * Converts the Tassi rates to the Shopify format.
 * The price is ALWAYS total_price (commission included), converted to cents.
 */
export function tassiRatesToShopify(
  rates: Rate[],
  now: Date = new Date(),
  locale: Locale = DEFAULT_LOCALE,
): ShopifyRate[] {
  return rates.flatMap((rate) => {
    let cents: number;
    try {
      cents = Amount.toCents(rate.total_price);
    } catch {
      // Unreadable price: the option is hidden rather than shown with a wrong price.
      return [];
    }

    const label = rateLabel(rate.option_type, locale);
    const days = typeof rate.estimated_days === "number" && rate.estimated_days > 0 ? rate.estimated_days : null;

    return [
      {
        service_name: label.name,
        service_code: toServiceCode(rate.option_type),
        total_price: String(cents),
        currency: Currency.EUR,
        description: days
          ? `${label.description} · ${t(locale, days > 1 ? "rates.days_other" : "rates.days_one", { count: days })}`
          : label.description,
        ...(days
          ? {
              min_delivery_date: addDays(now, days),
              max_delivery_date: addDays(now, days + DELIVERY_WINDOW_EXTRA_DAYS),
            }
          : {}),
      },
    ];
  });
}

function rateLabel(optionType: string, locale: Locale): { name: string; description: string } {
  const nameKey = `rates.${optionType}`;
  const descriptionKey = `rates.${optionType}.description`;

  return hasMessage(nameKey) && hasMessage(descriptionKey)
    ? { name: t(locale, nameKey), description: t(locale, descriptionKey) }
    : { name: `Tassi ${optionType}`, description: "" };
}

/**
 * The merchant's fallback rate, shown when Tassi does not answer in time.
 * Its service code is the standard option's: if the customer picks it, the paid order
 * still ships with Tassi standard, at the price Tassi charges then.
 */
export function fallbackShopifyRate(cents: number, locale: Locale = DEFAULT_LOCALE): ShopifyRate {
  return {
    service_name: t(locale, "rates.fallback.name"),
    service_code: toServiceCode(FALLBACK_OPTION),
    total_price: String(cents),
    currency: Currency.EUR,
    description: t(locale, "rates.fallback.description"),
  };
}

/** Date `days` days after `from`, as "YYYY-MM-DD" (UTC). */
function addDays(from: Date, days: number): string {
  const date = new Date(from.getTime());
  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}
