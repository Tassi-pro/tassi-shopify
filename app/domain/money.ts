/**
 * Tassi amounts.
 *
 * The API exchanges euro amounts as decimal strings ("11.35"). Shopify expects
 * cents. Converting through integers avoids floating-point rounding errors.
 */

const CENTS_PER_UNIT = 100;
const MAX_DECIMALS = 2;
const AMOUNT_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

/** "11.35" → 1135. Rejects more than two significant decimals. */
export function toCents(amount: string): number {
  const match = AMOUNT_PATTERN.exec(amount.trim());
  if (!match) {
    throw new Error(`Montant invalide : "${amount}"`);
  }

  const [, sign, units, rawDecimals = ""] = match;
  const decimals = rawDecimals.replace(/0+$/, "");
  if (decimals.length > MAX_DECIMALS) {
    throw new Error(`Montant avec plus de 2 décimales : "${amount}"`);
  }

  const cents = Number(units) * CENTS_PER_UNIT + Number(decimals.padEnd(MAX_DECIMALS, "0"));

  return sign === "-" ? -cents : cents;
}

/** 1135 → "11.35" */
export function fromCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error(`Un montant en centimes doit être entier : ${cents}`);
  }

  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const units = Math.floor(absolute / CENTS_PER_UNIT);
  const remainder = String(absolute % CENTS_PER_UNIT).padStart(MAX_DECIMALS, "0");

  return `${sign}${units}.${remainder}`;
}

/**
 * Amount typed by a merchant ("5", "5.5", "5,50") → cents.
 * null when it is not a positive amount with at most two decimals.
 */
export function parseAmountInput(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "" || normalized.startsWith("-")) return null;

  try {
    return toCents(normalized);
  } catch {
    return null;
  }
}

/** Converts an amount received from the API (string or number) into a string such as "988.65". */
export function normalizeAmount(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number") return fromCents(Math.round(value * CENTS_PER_UNIT));

  throw new Error(`Montant inattendu : ${typeof value}`);
}
