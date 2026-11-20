/**
 * Stable idempotency key for one step of an order: "order-1042-confirm".
 *
 * Sending the same key again makes Tassi return the first result instead of
 * creating a duplicate. After a 4xx error has been fixed, pass attempt = 2:
 * the old key would replay the error for 24 h.
 */
export function idempotencyKeyForOrder(orderRef: string, step: string, attempt = 1): string {
  const safeRef = orderRef.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const attemptSuffix = attempt > 1 ? `-${attempt}` : "";

  return `order-${safeRef}-${step}${attemptSuffix}`;
}
