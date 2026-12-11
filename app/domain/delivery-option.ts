/**
 * Tassi delivery options, and how they are identified in Shopify.
 *
 * At checkout each option is shown as a Shopify rate whose service code is
 * "tassi_<option>". The same code comes back on the paid order's shipping line.
 */
import { OptionType } from "@tassi/node";

const SERVICE_CODE_PATTERN = /^tassi_(\w+)$/;

/** "economy" → "tassi_economy" */
export function toServiceCode(optionType: string): string {
  return `tassi_${optionType}`;
}

/** "tassi_economy" → "economy". null when the code is not a known Tassi option. */
export function parseServiceCode(code: string | null | undefined): OptionType | null {
  const optionType = SERVICE_CODE_PATTERN.exec(code ?? "")?.[1];

  return Object.values(OptionType).find((known) => known === optionType) ?? null;
}
