import { TassiApiError, TassiNetworkError } from "@tassi/node";

/** True when the failure is transient and the operation should be retried later. */
export function isTemporaryTassiFailure(error: unknown): boolean {
  return error instanceof TassiNetworkError || (error instanceof TassiApiError && error.isTemporary);
}

/** True when Tassi answered 404: the resource no longer exists on its side. */
export function isTassiNotFound(error: unknown): boolean {
  return error instanceof TassiApiError && error.kind === "not_found";
}
