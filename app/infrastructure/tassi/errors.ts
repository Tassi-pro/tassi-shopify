import { TassiApiError, TassiNetworkError } from "@tassi/node";

/** True when the failure is transient and the operation should be retried later. */
export function isTemporaryTassiFailure(error: unknown): boolean {
  return error instanceof TassiNetworkError || (error instanceof TassiApiError && error.isTemporary);
}
