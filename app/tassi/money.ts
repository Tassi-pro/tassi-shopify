/**
 * Montants Tassi.
 *
 */

/** "11.35" → 1135. Refuse plus de deux décimales significatives. */
export function toCents(amount: string): number {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) {
    throw new Error(`Montant invalide : "${amount}"`);
  }
  const decimals = (match[3] ?? "").replace(/0+$/, "");
  if (decimals.length > 2) {
    throw new Error(`Montant avec plus de 2 décimales : "${amount}"`);
  }
  const cents = Number(match[2]) * 100 + Number(decimals.padEnd(2, "0"));

  return match[1] === "-" ? -cents : cents;
}

/** 1135 → "11.35" */
export function fromCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error(`Un montant en centimes doit être entier : ${cents}`);
  }
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);

  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Convertit un montant reçu de l'API (chaîne ou nombre) en chaîne "988.65". */
export function normalizeAmount(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number") return fromCents(Math.round(value * 100));

  throw new Error(`Montant inattendu : ${typeof value}`);
}
