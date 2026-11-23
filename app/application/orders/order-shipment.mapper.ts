/**
 * Translation of a Shopify order (orders/paid webhook) into a Tassi shipment.
 */
import { parseServiceCode, type DeliveryOptionType } from "../../domain/delivery-option";
import { splitPhone } from "../../domain/phone";
import { isBlank, joinNonBlank } from "../../domain/text";
import { gramsToParcelKg, totalShippableGrams } from "../../domain/weight";
import type { ShopifyLineItem, ShopifyOrder, ShopifyShippingAddress } from "../../infrastructure/shopify/types";
import type { CreateShipmentParams, ShipmentCustomer, ShipmentItem } from "../../infrastructure/tassi/types";

const TASSI_CURRENCY = "EUR";
const FALLBACK_FIRSTNAME = "Client";
const FALLBACK_LASTNAME = "-";
const FALLBACK_ITEM_DESCRIPTION = "Article";

export type ShipmentMapping = { params: CreateShipmentParams } | { problems: string[] };

/** The delivery option the customer picked at checkout. null when the order does not use Tassi. */
export function tassiOptionFromOrder(order: ShopifyOrder): DeliveryOptionType | null {
  for (const line of order.shipping_lines ?? []) {
    const optionType = parseServiceCode(line.code);
    if (optionType) return optionType;
  }

  return null;
}

/**
 * Builds the createShipment parameters, or the list of problems to show the merchant
 * (incomplete address, missing phone…). Every problem is reported at once.
 */
export function orderToShipmentParams(
  order: ShopifyOrder,
  pickupPointId: number,
  /** Customs (HS) code of each variant, keyed by variant ID. */
  hsCodes: ReadonlyMap<string, string> = new Map(),
): ShipmentMapping {
  const address = order.shipping_address;
  const email = order.email ?? order.contact_email ?? null;
  const phone = address?.phone ?? order.phone ?? null;
  const items = shippableItems(order);
  const grams = totalShippableGrams(items);

  const problems = orderProblems(order, { email, phone, items, grams });
  if (problems.length > 0 || !address) return { problems };

  return {
    params: {
      pickup_point_id: pickupPointId,
      customer: toCustomer(address, String(email), String(phone)),
      package: {
        description: `Commande ${order.name}`,
        weight: gramsToParcelKg(grams),
        currency: TASSI_CURRENCY,
        order_reference: order.name,
        items: items.map((item) => toShipmentItem(item, hsCodeOf(item, hsCodes))),
      },
    },
  };
}

/** Names of the shipped products that have no HS code: customs need one to cross a border. */
export function productsWithoutHsCode(order: ShopifyOrder, hsCodes: ReadonlyMap<string, string>): string[] {
  return shippableItems(order)
    .filter((item) => !hsCodeOf(item, hsCodes))
    .map((item) => item.title?.trim() || FALLBACK_ITEM_DESCRIPTION);
}

/** Variant IDs of the shipped products, to look up their HS codes. */
export function shippedVariantIds(order: ShopifyOrder): string[] {
  return [...new Set(shippableItems(order).flatMap((item) => (item.variant_id ? [String(item.variant_id)] : [])))];
}

function hsCodeOf(item: ShopifyLineItem, hsCodes: ReadonlyMap<string, string>): string | undefined {
  return item.variant_id ? hsCodes.get(String(item.variant_id)) : undefined;
}

function shippableItems(order: ShopifyOrder): ShopifyLineItem[] {
  return (order.line_items ?? []).filter((item) => item.requires_shipping !== false && item.quantity > 0);
}

function orderProblems(
  order: ShopifyOrder,
  facts: { email: string | null; phone: string | null; items: ShopifyLineItem[]; grams: number },
): string[] {
  const address = order.shipping_address;
  const problems: string[] = [];

  if (order.currency?.toUpperCase() !== TASSI_CURRENCY) {
    problems.push(`La commande est en ${order.currency} : Tassi ne facture qu'en euros.`);
  }
  if (!address) problems.push("La commande n'a pas d'adresse de livraison.");
  if (address && isBlank(address.address1)) problems.push("L'adresse de livraison est vide.");
  if (address && isBlank(address.country_code)) problems.push("Le pays de livraison est manquant.");
  if (isBlank(facts.phone)) {
    problems.push("Le numéro de téléphone du client est manquant : rendez-le obligatoire au checkout.");
  }
  if (isBlank(facts.email)) problems.push("L'e-mail du client est manquant.");
  if (facts.items.length === 0) problems.push("La commande ne contient aucun article à expédier.");
  if (facts.items.length > 0 && facts.grams <= 0) {
    problems.push("Le poids des articles est nul : renseignez le poids des produits dans Shopify.");
  }

  return problems;
}

function toCustomer(address: ShopifyShippingAddress, email: string, phone: string): ShipmentCustomer {
  const country = String(address.country_code).toUpperCase();
  const { prefix, number } = splitPhone(phone, country);
  const hasCoordinates = typeof address.latitude === "number" && typeof address.longitude === "number";

  return {
    firstname: address.first_name?.trim() || FALLBACK_FIRSTNAME,
    lastname: address.last_name?.trim() || FALLBACK_LASTNAME,
    email: email.trim(),
    ...(prefix ? { phone_prefix: prefix } : {}),
    phone_number: number,
    address: joinNonBlank([address.address1, address.address2]),
    country_code: country,
    ...(address.city ? { city: address.city } : {}),
    ...(address.zip ? { postal_code: address.zip } : {}),
    ...(hasCoordinates ? { latitude: address.latitude as number, longitude: address.longitude as number } : {}),
  };
}

function toShipmentItem(item: ShopifyLineItem, hsCode: string | undefined): ShipmentItem {
  return {
    description: item.title?.trim() || FALLBACK_ITEM_DESCRIPTION,
    quantity: item.quantity,
    unit_value: Number(item.price ?? 0),
    ...(hsCode ? { hs_code: hsCode } : {}),
  };
}
