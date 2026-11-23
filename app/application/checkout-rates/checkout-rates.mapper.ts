/**
 * Translation between the Shopify Carrier Service format and the Tassi rates format.
 */
import { toServiceCode } from "../../domain/delivery-option";
import { toCents } from "../../domain/money";
import { joinNonBlank } from "../../domain/text";
import { gramsToParcelKg, totalShippableGrams } from "../../domain/weight";
import type { ShopifyRate, ShopifyRateRequest } from "../../infrastructure/shopify/types";
import type { Rate, RatesParams } from "../../infrastructure/tassi/types";

const TASSI_CURRENCY = "EUR";
const FALLBACK_OPTION = "standard";
/** Shopify shows a delivery window: from the Tassi estimate to a couple of days later. */
const DELIVERY_WINDOW_EXTRA_DAYS = 2;

const LABELS: Record<string, { name: string; description: string }> = {
  express: { name: "Tassi Express", description: "Livraison la plus rapide" },
  standard: { name: "Tassi Standard", description: "Le meilleur équilibre entre prix et délai" },
  economy: { name: "Tassi Économique", description: "Le prix le plus bas" },
};

export type RatesRequestMapping = { params: RatesParams } | { skip: string };

// ─── Shopify → Tassi ────────────────────────────────────────────────────────

/**
 * Builds the getRates parameters from the Shopify request,
 * or explains why Tassi cannot serve it.
 */
export function shopifyRequestToTassi(request: ShopifyRateRequest, pickupPointId: number): RatesRequestMapping {
  const { rate } = request;

  if (rate.currency?.toUpperCase() !== TASSI_CURRENCY) {
    return { skip: `devise ${rate.currency} : Tassi ne facture qu'en euros` };
  }
  const country = rate.destination?.country?.toUpperCase();
  if (!country) {
    return { skip: "pays de destination absent" };
  }
  const weight = gramsToParcelKg(totalShippableGrams(rate.items ?? []));
  if (weight <= 0) {
    return { skip: "poids nul : renseignez le poids des produits dans Shopify" };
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
export function tassiRatesToShopify(rates: Rate[], now: Date = new Date()): ShopifyRate[] {
  return rates.flatMap((rate) => {
    const cents = safeToCents(rate.total_price);
    // Unreadable price: the option is hidden rather than shown with a wrong price.
    if (cents === null) return [];

    return [toShopifyRate(rate, cents, now)];
  });
}

function toShopifyRate(rate: Rate, cents: number, now: Date): ShopifyRate {
  const label = LABELS[rate.option_type] ?? { name: `Tassi ${rate.option_type}`, description: "" };
  const days = estimatedDays(rate);

  return {
    service_name: label.name,
    service_code: toServiceCode(rate.option_type),
    total_price: String(cents),
    currency: TASSI_CURRENCY,
    description: days ? `${label.description} · environ ${days} jour${days > 1 ? "s" : ""}` : label.description,
    ...(days
      ? { min_delivery_date: addDays(now, days), max_delivery_date: addDays(now, days + DELIVERY_WINDOW_EXTRA_DAYS) }
      : {}),
  };
}

/**
 * The merchant's fallback rate, shown when Tassi does not answer in time.
 * Its service code is the standard option's: if the customer picks it, the paid order
 * still ships with Tassi standard, at the price Tassi charges then.
 */
export function fallbackShopifyRate(cents: number): ShopifyRate {
  return {
    service_name: "Livraison Tassi",
    service_code: toServiceCode(FALLBACK_OPTION),
    total_price: String(cents),
    currency: TASSI_CURRENCY,
    description: "Livraison à domicile par Tassi",
  };
}

function safeToCents(amount: string): number | null {
  try {
    return toCents(amount);
  } catch {
    return null;
  }
}

function estimatedDays(rate: Rate): number | null {
  return typeof rate.estimated_days === "number" && rate.estimated_days > 0 ? rate.estimated_days : null;
}

/** Date `days` days after `from`, as "YYYY-MM-DD" (UTC). */
function addDays(from: Date, days: number): string {
  const date = new Date(from.getTime());
  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}
