/**
 * Tassi API payloads. Only the fields the app uses are typed; the API may return more.
 */
import type { DeliveryOptionType } from "../../domain/delivery-option";

export type OptionType = DeliveryOptionType;

export interface Rate {
  option_type: OptionType;
  /** Amount to display and charge: Tassi commission included. */
  total_price: string;
  carrier_cost?: string;
  commission?: string;
  estimated_days?: number | null;
  [key: string]: unknown;
}

export interface RatesResponse {
  rates: Rate[];
  international: boolean;
  [key: string]: unknown;
}

export interface RatesParams {
  pickup_point_id: number;
  destination: {
    latitude?: number;
    longitude?: number;
    plus_code?: string;
    address?: string;
    city?: string;
    postal_code?: string;
    country_code: string;
  };
  package: { weight: number; dimensions?: string };
}

export interface DeliveryOption {
  option_type: OptionType;
  /** WARNING: without the Tassi commission. Never charge this amount. */
  cost: string;
  route: { id: number; [key: string]: unknown };
  [key: string]: unknown;
}

export interface CreateShipmentResponse {
  shipment: { id: number; tracking_number: string; status: string; [key: string]: unknown };
  delivery_options: DeliveryOption[];
  [key: string]: unknown;
}

export interface ShipmentItem {
  description: string;
  quantity: number;
  unit_value: number;
  hs_code?: string;
  [key: string]: unknown;
}

export interface ShipmentCustomer {
  firstname: string;
  lastname: string;
  email: string;
  phone_prefix?: string;
  phone_number: string;
  address: string;
  city?: string;
  postal_code?: string;
  country_code?: string;
  latitude?: number;
  longitude?: number;
  [key: string]: unknown;
}

export interface CreateShipmentParams {
  pickup_point_id?: number;
  customer_id?: number;
  customer?: ShipmentCustomer;
  package: {
    weight: number;
    currency?: string;
    description?: string;
    dimensions?: string;
    order_reference?: string;
    items: ShipmentItem[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type TassiRecord = Record<string, unknown>;

/** Known values: "pending", "generated", "printed", "cancelled". */
export type ShippingLabelStatus = string;

export interface ShippingLabel {
  id: number;
  status: ShippingLabelStatus;
  /** PDF link, no API key needed. Expires after 2 h: read it when showing it, never store it. */
  download_url?: string | null;
  [key: string]: unknown;
}

export type WebhookEndpointStatus = "enabled" | "disabled";

export interface WebhookEndpointInput {
  url: string;
  description?: string;
  /** Event types, or ["*"] for all of them. */
  enabled_events: string[];
}

export interface WebhookEndpoint {
  id: number;
  url: string;
  description: string | null;
  enabled_events: string[];
  status: WebhookEndpointStatus;
  disabled_reason: string | null;
  secret_hint: string;
}

export function findRate(response: RatesResponse, optionType: OptionType): Rate | undefined {
  return response.rates?.find((rate) => rate.option_type === optionType);
}

export function findOption(response: CreateShipmentResponse, optionType: OptionType): DeliveryOption | undefined {
  return response.delivery_options?.find((option) => option.option_type === optionType);
}
