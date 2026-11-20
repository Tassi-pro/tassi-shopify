/**
 * Tassi delivery options, and how they are identified in Shopify.
 *
 * At checkout each option is shown as a Shopify rate whose service code is
 * "tassi_<option>". The same code comes back on the paid order's shipping line.
 */

export const DELIVERY_OPTION_TYPES = ["express", "economy", "standard"] as const;

export type DeliveryOptionType = (typeof DELIVERY_OPTION_TYPES)[number];

const SERVICE_CODE_PATTERN = /^tassi_(\w+)$/;

/** "economy" → "tassi_economy" */
export function toServiceCode(optionType: string): string {
  return `tassi_${optionType}`;
}

/** "tassi_economy" → "economy". null when the code is not a known Tassi option. */
export function parseServiceCode(code: string | null | undefined): DeliveryOptionType | null {
  const optionType = SERVICE_CODE_PATTERN.exec(code ?? "")?.[1];

  return isDeliveryOptionType(optionType) ? optionType : null;
}

function isDeliveryOptionType(value: string | undefined): value is DeliveryOptionType {
  return (DELIVERY_OPTION_TYPES as readonly string[]).includes(value ?? "");
}
