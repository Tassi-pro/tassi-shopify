/** The Tassi API a shop talks to: the sandbox (fake payments) or production. */
export type TassiEnvironment = "sandbox" | "production";

/** Reads a stored or submitted value. null when it is not a known environment. */
export function parseTassiEnvironment(value: unknown): TassiEnvironment | null {
  return value === "sandbox" || value === "production" ? value : null;
}
