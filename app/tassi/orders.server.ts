/**
 * Traduction d'une commande Shopify (webhook orders/paid) en expédition Tassi.
 */
import type { CreateShipmentParams, OptionType } from "./client.server";

// Le format de Shopify (seuls les champs utilisés)

export interface ShopifyOrder {
  id: number | string;
  name: string; // "#1001"
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  currency: string;
  shipping_lines?: Array<{
    code?: string | null;
    title?: string | null;
    source?: string | null;
    price?: string | null;
  }>;
  shipping_address?: {
    first_name?: string | null;
    last_name?: string | null;
    address1?: string | null;
    address2?: string | null;
    city?: string | null;
    zip?: string | null;
    country_code?: string | null;
    phone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  line_items?: Array<{
    title?: string | null;
    quantity: number;
    grams?: number | null;
    price?: string | null;
    requires_shipping?: boolean | null;
  }>;
}

//  Mode de livraison

const OPTION_TYPES: OptionType[] = ["express", "economy", "standard"];

/** "tassi_economy" → "economy". null si la commande n'utilise pas Tassi. */
export function tassiOptionFromOrder(order: ShopifyOrder): OptionType | null {
  for (const line of order.shipping_lines ?? []) {
    const match = /^tassi_(\w+)$/.exec(line.code ?? "");
    if (match && (OPTION_TYPES as string[]).includes(match[1])) {
      return match[1] as OptionType;
    }
  }

  return null;
}

//  Téléphone

/** Indicatifs des pays couverts par Tassi (README, section 5). */
const CALLING_CODES: Record<string, string> = {
  BJ: "+229",
  TG: "+228",
  GH: "+233",
  NG: "+234",
  CI: "+225",
  BF: "+226",
  ML: "+223",
  NE: "+227",
  SN: "+221",
  GN: "+224",
  FR: "+33",
  BE: "+32",
  DE: "+49",
  ES: "+34",
  IT: "+39",
};

/**
 * "+2290196493732" (pays BJ) → { phone_prefix: "+229", phone_number: "0196493732" }.
 * Si l'indicatif ne correspond pas au pays, on envoie le numéro complet tel quel.
 */
export function splitPhone(phone: string, countryCode: string): { phone_prefix?: string; phone_number: string } {
  const compact = phone.replace(/[\s.()-]/g, "");
  const prefix = CALLING_CODES[countryCode.toUpperCase()];
  if (prefix && compact.startsWith(prefix) && compact.length > prefix.length) {
    return { phone_prefix: prefix, phone_number: compact.slice(prefix.length) };
  }

  return { phone_number: compact };
}

//  Commande → expédition

function blank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === "";
}

/**
 * Construit les paramètres de createShipment, ou la liste des problèmes à montrer
 * au marchand (adresse incomplète, téléphone manquant…).
 */
export function orderToShipmentParams(
  order: ShopifyOrder,
  pickupPointId: number,
): { params: CreateShipmentParams } | { problems: string[] } {
  const problems: string[] = [];
  const a = order.shipping_address;
  const email = order.email ?? order.contact_email ?? null;
  const phone = a?.phone ?? order.phone ?? null;

  if (order.currency?.toUpperCase() !== "EUR")
    problems.push(`La commande est en ${order.currency} : Tassi ne facture qu'en euros.`);
  if (!a) problems.push("La commande n'a pas d'adresse de livraison.");
  if (a && blank(a.address1)) problems.push("L'adresse de livraison est vide.");
  if (a && blank(a.country_code)) problems.push("Le pays de livraison est manquant.");
  if (blank(phone)) problems.push("Le numéro de téléphone du client est manquant : rendez-le obligatoire au checkout.");
  if (blank(email)) problems.push("L'e-mail du client est manquant.");

  const items = (order.line_items ?? []).filter((item) => item.requires_shipping !== false && item.quantity > 0);
  if (items.length === 0) problems.push("La commande ne contient aucun article à expédier.");

  const grams = items.reduce((sum, item) => sum + Math.max(0, item.grams ?? 0) * item.quantity, 0);
  if (items.length > 0 && grams <= 0)
    problems.push("Le poids des articles est nul : renseignez le poids des produits dans Shopify.");

  if (problems.length > 0 || !a) return { problems };

  const country = String(a.country_code).toUpperCase();
  const hasCoordinates = typeof a.latitude === "number" && typeof a.longitude === "number";

  return {
    params: {
      pickup_point_id: pickupPointId,
      customer: {
        firstname: a.first_name?.trim() || "Client",
        lastname: a.last_name?.trim() || "-",
        email: String(email).trim(),
        ...splitPhone(String(phone), country),
        address: [a.address1, a.address2].filter((p) => !blank(p)).join(", "),
        country_code: country,
        ...(a.city ? { city: a.city } : {}),
        ...(a.zip ? { postal_code: a.zip } : {}),
        ...(hasCoordinates ? { latitude: a.latitude as number, longitude: a.longitude as number } : {}),
      },
      package: {
        description: `Commande ${order.name}`,
        weight: Math.max(0.1, Math.round(grams / 100) / 10),
        currency: "EUR",
        order_reference: order.name,
        items: items.map((item) => ({
          description: item.title?.trim() || "Article",
          quantity: item.quantity,
          unit_value: Number(item.price ?? 0),
        })),
      },
    },
  };
}
