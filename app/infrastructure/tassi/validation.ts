/**
 * Checks done before calling the API, so the merchant gets every problem at once
 * and in plain words, instead of one cryptic 400 or 422 at a time.
 */
import { isBlank } from "../../domain/text";
import { TassiError, TassiValidationError } from "./errors";
import type { CreateShipmentParams, RatesParams, ShipmentCustomer, ShipmentItem } from "./types";

const ACCEPTED_CURRENCY = "EUR";
const WEIGHT_PROBLEM = "Le poids du colis doit être supérieur à 0 kg.";
const PICKUP_POINT_PROBLEM = "Le point de collecte est obligatoire.";

const REQUIRED_CUSTOMER_FIELDS: Array<[keyof ShipmentCustomer, string]> = [
  ["firstname", "le prénom"],
  ["lastname", "le nom"],
  ["email", "l'e-mail"],
  ["phone_number", "le téléphone"],
  ["address", "l'adresse"],
];

export function validateRatesParams(params: RatesParams): void {
  const problems: string[] = [];
  if (!params.pickup_point_id) problems.push(PICKUP_POINT_PROBLEM);
  if (!params.destination?.country_code) problems.push("Le pays de destination est obligatoire.");
  if (!(params.package?.weight > 0)) problems.push(WEIGHT_PROBLEM);

  throwIfAny(problems);
}

export function validateShipmentParams(params: CreateShipmentParams, international: boolean): void {
  throwIfAny([...pickupPointProblems(params), ...customerProblems(params), ...packageProblems(params, international)]);
}

export function assertPositiveId(id: number): number {
  if (!Number.isInteger(id) || id <= 0) throw new TassiError("Un identifiant doit être un entier positif.");

  return id;
}

function pickupPointProblems(params: CreateShipmentParams): string[] {
  return params.pickup_point_id === undefined && params.pickup_point === undefined ? [PICKUP_POINT_PROBLEM] : [];
}

function customerProblems(params: CreateShipmentParams): string[] {
  // An existing Tassi customer replaces the inline customer details.
  if (params.customer_id !== undefined) return [];

  const customer = params.customer;
  if (!customer) return ["Le destinataire est obligatoire."];

  return REQUIRED_CUSTOMER_FIELDS.filter(([field]) => isBlank(customer[field])).map(([field, label]) => {
    const suffix = field === "address" ? ", même avec des coordonnées GPS" : "";

    return `Destinataire : ${label} est obligatoire${suffix}.`;
  });
}

function packageProblems(params: CreateShipmentParams, international: boolean): string[] {
  const parcel = params.package;
  if (!parcel) return ["Le colis est obligatoire."];

  const problems: string[] = [];
  if (!(parcel.weight > 0)) problems.push(WEIGHT_PROBLEM);
  if (parcel.currency !== undefined && parcel.currency.toUpperCase() !== ACCEPTED_CURRENCY) {
    problems.push("Seul l'euro (EUR) est accepté.");
  }

  if (!Array.isArray(parcel.items) || parcel.items.length === 0) {
    problems.push("Le colis doit contenir au moins un article.");
  } else {
    parcel.items.forEach((item, index) => problems.push(...itemProblems(item, index + 1, international)));
  }

  return problems;
}

function itemProblems(item: ShipmentItem, position: number, international: boolean): string[] {
  const problems: string[] = [];
  if (isBlank(item.description)) problems.push(`Article ${position} : la description est obligatoire.`);
  if (!Number.isInteger(item.quantity) || item.quantity < 1) {
    problems.push(`Article ${position} : la quantité doit être un entier d'au moins 1.`);
  }
  if (typeof item.unit_value !== "number" || item.unit_value < 0) {
    problems.push(`Article ${position} : la valeur unitaire est obligatoire.`);
  }
  // Customs need the HS code of every item crossing a border.
  if (international && isBlank(item.hs_code)) {
    problems.push(`Article ${position} : le code SH est obligatoire pour un envoi international.`);
  }

  return problems;
}

function throwIfAny(problems: string[]): void {
  if (problems.length > 0) throw new TassiValidationError(problems);
}
