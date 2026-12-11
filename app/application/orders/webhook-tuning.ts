import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";

/** Shopify waits about 5 s for a webhook answer: one quick retry at most. */
export const SHOPIFY_WEBHOOK_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 1 };

/** The queue answers no one: time for a slow Tassi, and a few retries. */
export const QUEUE_TUNING: TassiClientTuning = { timeoutMs: 20000, maxRetries: 2 };
