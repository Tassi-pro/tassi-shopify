import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Checks that a call really comes from Shopify: the X-Shopify-Hmac-Sha256 header
 * holds the base64 HMAC-SHA256 of the raw body, computed with the app secret.
 */
export function verifyShopifyHmac(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const received = Buffer.from(header, "base64");

  // timingSafeEqual requires two buffers of the same length.
  return received.length === expected.length && timingSafeEqual(received, expected);
}
