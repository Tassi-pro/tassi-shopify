/**
 * Checks done before calling the API, so the merchant gets every problem at once
 * and in plain words, instead of one cryptic 400 or 422 at a time.
 */
import { isBlank } from "../../domain/text";
import { TassiError, TassiValidationError } from "./errors";
import type { CreateShipmentParams, RatesParams, ShipmentCustomer, ShipmentItem } from "./types";

const ACCEPTED_CURRENCY = "EUR";
const WEIGHT_PROBLEM = "The parcel weight must be greater than 0 kg.";
const PICKUP_POINT_PROBLEM = "The pickup point is required.";

const REQUIRED_CUSTOMER_FIELDS: Array<[keyof ShipmentCustomer, string]> = [
  ["firstname", "first name"],
  ["lastname", "last name"],
  ["email", "email"],
  ["phone_number", "phone number"],
  ["address", "address"],
];

export function validateRatesParams(params: RatesParams): void {
  const problems: string[] = [];
  if (!params.pickup_point_id) problems.push(PICKUP_POINT_PROBLEM);
  if (!params.destination?.country_code) problems.push("The destination country is required.");
  if (!(params.package?.weight > 0)) problems.push(WEIGHT_PROBLEM);

  throwIfAny(problems);
}

export function validateShipmentParams(params: CreateShipmentParams, international: boolean): void {
  throwIfAny([...pickupPointProblems(params), ...customerProblems(params), ...packageProblems(params, international)]);
}

export function assertPositiveId(id: number): number {
  if (!Number.isInteger(id) || id <= 0) throw new TassiError("An ID must be a positive integer.");

  return id;
}

function pickupPointProblems(params: CreateShipmentParams): string[] {
  return params.pickup_point_id === undefined && params.pickup_point === undefined ? [PICKUP_POINT_PROBLEM] : [];
}

function customerProblems(params: CreateShipmentParams): string[] {
  // An existing Tassi customer replaces the inline customer details.
  if (params.customer_id !== undefined) return [];

  const customer = params.customer;
  if (!customer) return ["The recipient is required."];

  return REQUIRED_CUSTOMER_FIELDS.filter(([field]) => isBlank(customer[field])).map(([field, label]) => {
    const suffix = field === "address" ? ", even with GPS coordinates" : "";

    return `Recipient: ${label} is required${suffix}.`;
  });
}

function packageProblems(params: CreateShipmentParams, international: boolean): string[] {
  const parcel = params.package;
  if (!parcel) return ["The parcel is required."];

  const problems: string[] = [];
  if (!(parcel.weight > 0)) problems.push(WEIGHT_PROBLEM);
  if (parcel.currency !== undefined && parcel.currency.toUpperCase() !== ACCEPTED_CURRENCY) {
    problems.push("Only the euro (EUR) is accepted.");
  }

  if (!Array.isArray(parcel.items) || parcel.items.length === 0) {
    problems.push("The parcel must contain at least one item.");
  } else {
    parcel.items.forEach((item, index) => problems.push(...itemProblems(item, index + 1, international)));
  }

  return problems;
}

function itemProblems(item: ShipmentItem, position: number, international: boolean): string[] {
  const problems: string[] = [];
  if (isBlank(item.description)) problems.push(`Item ${position}: the description is required.`);
  if (!Number.isInteger(item.quantity) || item.quantity < 1) {
    problems.push(`Item ${position}: the quantity must be an integer of at least 1.`);
  }
  if (typeof item.unit_value !== "number" || item.unit_value < 0) {
    problems.push(`Item ${position}: the unit value is required.`);
  }
  // Customs need the HS code of every item crossing a border.
  if (international && isBlank(item.hs_code)) {
    problems.push(`Item ${position}: the HS code is required for an international shipment.`);
  }

  return problems;
}

function throwIfAny(problems: string[]): void {
  if (problems.length > 0) throw new TassiValidationError(problems);
}
