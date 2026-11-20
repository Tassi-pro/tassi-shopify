/**
 * Traduction entre le format du Carrier Service de Shopify et celui de Tassi.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import type { Rate, RatesParams } from "./client.server";
import { toCents } from "./money";

// Le format de Shopify

/** Ce que Shopify envoie au checkout (seuls les champs utilisés). */
export interface ShopifyRateRequest {
  rate: {
    origin?: ShopifyAddress;
    destination: ShopifyAddress;
    items: Array<{
      name?: string;
      quantity: number;
      grams: number;
      price?: number;
      requires_shipping?: boolean;
    }>;
    currency: string;
    locale?: string;
  };
}

interface ShopifyAddress {
  country?: string | null;
  postal_code?: string | null;
  province?: string | null;
  city?: string | null;
  address1?: string | null;
  address2?: string | null;
}

/** Ce que Shopify attend en réponse. total_price en centimes, sous forme de chaîne. */
export interface ShopifyRate {
  service_name: string;
  service_code: string;
  total_price: string;
  currency: string;
  description: string;
  min_delivery_date?: string;
  max_delivery_date?: string;
}

// Authentification de l'appel

/**
 * Vérifie que l'appel vient bien de Shopify : l'en-tête X-Shopify-Hmac-Sha256
 * contient le HMAC-SHA256 du corps brut, en base64, calculé avec le secret de l'app.
 */
export function verifyShopifyHmac(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const received = Buffer.from(header, "base64");

  return received.length === expected.length && timingSafeEqual(received, expected);
}

// Shopify et Tassi

/** Poids total des articles à expédier, en kg, arrondi à 0,1 kg près (au moins 0,1 kg). */
export function totalWeightKg(items: ShopifyRateRequest["rate"]["items"]): number {
  const grams = items
    .filter((item) => item.requires_shipping !== false)
    .reduce((sum, item) => sum + Math.max(0, item.grams) * Math.max(0, item.quantity), 0);

  return grams <= 0 ? 0 : Math.max(0.1, Math.round(grams / 100) / 10);
}

/**
 * Construit les paramètres de getRates à partir de la demande de Shopify,
 * ou explique pourquoi Tassi ne peut pas la servir.
 */
export function shopifyRequestToTassi(
  request: ShopifyRateRequest,
  pickupPointId: number,
): { params: RatesParams } | { skip: string } {
  const { rate } = request;

  if (rate.currency?.toUpperCase() !== "EUR") {
    return { skip: `devise ${rate.currency} : Tassi ne facture qu'en euros` };
  }
  const country = rate.destination?.country?.toUpperCase();
  if (!country) {
    return { skip: "pays de destination absent" };
  }
  const weight = totalWeightKg(rate.items ?? []);
  if (weight <= 0) {
    return { skip: "poids nul : renseignez le poids des produits dans Shopify" };
  }

  const d = rate.destination;
  const address = [d.address1, d.address2].filter((part) => part && part.trim() !== "").join(", ");

  return {
    params: {
      pickup_point_id: pickupPointId,
      destination: {
        country_code: country,
        ...(d.city ? { city: d.city } : {}),
        ...(d.postal_code ? { postal_code: d.postal_code } : {}),
        ...(address ? { address } : {}),
      },
      package: { weight },
    },
  };
}

// Tassi et Shopify

const LABELS: Record<string, { name: string; description: string }> = {
  express: { name: "Tassi Express", description: "Livraison la plus rapide" },
  standard: { name: "Tassi Standard", description: "Le meilleur équilibre entre prix et délai" },
  economy: { name: "Tassi Économique", description: "Le prix le plus bas" },
};

function addDays(from: Date, days: number): string {
  const date = new Date(from.getTime());
  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

/**
 * Convertit les tarifs Tassi au format Shopify.
 * Le prix est TOUJOURS le total_price (commission comprise), converti en centimes.
 */
export function tassiRatesToShopify(rates: Rate[], now: Date = new Date()): ShopifyRate[] {
  return rates.flatMap((rate) => {
    let cents: number;
    try {
      cents = toCents(rate.total_price);
    } catch {
      return []; // prix illisible : on n'affiche pas cette option plutôt qu'un prix faux
    }

    const label = LABELS[rate.option_type] ?? { name: `Tassi ${rate.option_type}`, description: "" };
    const days = typeof rate.estimated_days === "number" && rate.estimated_days > 0 ? rate.estimated_days : null;

    return [
      {
        service_name: label.name,
        service_code: `tassi_${rate.option_type}`,
        total_price: String(cents),
        currency: "EUR",
        description: days ? `${label.description} · environ ${days} jour${days > 1 ? "s" : ""}` : label.description,
        ...(days ? { min_delivery_date: addDays(now, days), max_delivery_date: addDays(now, days + 2) } : {}),
      },
    ];
  });
}
