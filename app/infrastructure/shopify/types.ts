/**
 * Shopify payloads used by the app. Only the fields the app reads are typed.
 */
import type { authenticate } from "../../shopify.server";

/** Admin API context of an authenticated merchant request. */
export type ShopifyAdmin = Awaited<ReturnType<typeof authenticate.admin>>["admin"];

// ─── Carrier Service (checkout rates) ───────────────────────────────────────

export interface ShopifyAddress {
  country?: string | null;
  postal_code?: string | null;
  province?: string | null;
  city?: string | null;
  address1?: string | null;
  address2?: string | null;
}

export interface ShopifyRateItem {
  name?: string;
  quantity: number;
  grams: number;
  price?: number;
  requires_shipping?: boolean;
}

/** What Shopify sends at checkout. */
export interface ShopifyRateRequest {
  rate: {
    origin?: ShopifyAddress;
    destination: ShopifyAddress;
    items: ShopifyRateItem[];
    currency: string;
    locale?: string;
  };
}

/** What Shopify expects in return. total_price is in cents, as a string. */
export interface ShopifyRate {
  service_name: string;
  service_code: string;
  total_price: string;
  currency: string;
  description: string;
  min_delivery_date?: string;
  max_delivery_date?: string;
}

// ─── Orders (orders/paid webhook) ───────────────────────────────────────────

export interface ShopifyShippingAddress {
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
}

export interface ShopifyLineItem {
  /** Product variant, used to read its customs (HS) code. null for a custom item. */
  variant_id?: number | string | null;
  title?: string | null;
  quantity: number;
  grams?: number | null;
  price?: string | null;
  requires_shipping?: boolean | null;
}

export interface ShopifyOrder {
  id: number | string;
  /** Display name, e.g. "#1001". */
  name: string;
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  currency: string;
  /** Set once the order is cancelled (ISO date). */
  cancelled_at?: string | null;
  shipping_lines?: Array<{
    code?: string | null;
    title?: string | null;
    source?: string | null;
    price?: string | null;
  }>;
  shipping_address?: ShopifyShippingAddress | null;
  line_items?: ShopifyLineItem[];
}
