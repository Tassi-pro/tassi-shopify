/** True for null, undefined, or a value whose text is only whitespace. */
export function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === "";
}

/** Joins the non-blank parts, e.g. the two lines of an address. */
export function joinNonBlank(parts: Array<string | null | undefined>, separator = ", "): string {
  return parts.filter((part): part is string => !isBlank(part)).join(separator);
}
