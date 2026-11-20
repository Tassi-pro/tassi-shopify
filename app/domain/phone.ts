/** Calling codes of the countries covered by Tassi (README, section 5). */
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

const PHONE_SEPARATORS = /[\s.()-]/g;

export interface SplitPhone {
  prefix?: string;
  number: string;
}

/**
 * "+2290196493732" (country BJ) → { prefix: "+229", number: "0196493732" }.
 * When the calling code does not match the country, the full number is kept as is.
 */
export function splitPhone(phone: string, countryCode: string): SplitPhone {
  const compact = phone.replace(PHONE_SEPARATORS, "");
  const prefix = CALLING_CODES[countryCode.toUpperCase()];

  if (prefix && compact.startsWith(prefix) && compact.length > prefix.length) {
    return { prefix, number: compact.slice(prefix.length) };
  }

  return { number: compact };
}
