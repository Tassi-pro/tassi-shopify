/**
 * Use case: the merchant retries a shipment.
 *
 * Two cases:
 * - Tassi refused it at creation: the merchant fixed the order (address, phone, HS code…).
 * - Tassi ended it before any pickup (the carrier refused the route…): a new shipment is
 *   needed. The old one is cancelled first, so its funds are not held twice.
 *
 * The order is read again from Shopify, so the fixes are taken into account, then shipped
 * like a newly paid order, with new idempotency keys.
 *
 * Never in parallel with the queue: an order still queued is requeued for now (or left to the
 * worker that is shipping it), and a temporary failure hands the order over to the queue.
 */
import { IdempotencyKey } from "@tassi/node";

import { DEFAULT_LOCALE, t, type Locale, type MessageKey } from "../../i18n";
import { createLogger, errorMessage } from "../../infrastructure/logging/logger.server";
import { removeIdlePaidOrder } from "../../infrastructure/persistence/paid-order-queue.repository.server";
import {
  findShopShipment,
  startNewAttempt,
  startOverWithNewShipment,
} from "../../infrastructure/persistence/shipment.repository.server";
import { fetchOrder } from "../../infrastructure/shopify/order.gateway.server";
import { findHsCodes } from "../../infrastructure/shopify/product-customs.gateway.server";
import type { TassiShipment } from "@prisma/client";
import type { ShopifyAdmin } from "../../infrastructure/shopify/types";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isTemporaryTassiFailure } from "../../infrastructure/tassi/errors";
import { endedBeforePickup, isRetryable } from "../shipments/shipment-retry";
import { tassiContextForShop } from "../shop-settings/shop-settings.server";
import { queuePaidOrder, wakePaidOrderQueue } from "./paid-order-queue.server";
import { shipPaidOrder, type ShipPaidOrderOutcome } from "./ship-paid-order.server";

export type RetryShipmentResult = { ok: boolean; message: string };

const OUTCOME_RESULTS: Record<ShipPaidOrderOutcome, { ok: boolean; key: MessageKey }> = {
  shipped: { ok: true, key: "retry.shipped" },
  already_shipped: { ok: true, key: "retry.already_shipped" },
  rejected: { ok: false, key: "retry.rejected" },
  retry_later: { ok: false, key: "retry.retry_later" },
  cancelled: { ok: false, key: "retry.cancelled" },
  not_tassi: { ok: false, key: "retry.not_tassi" },
};

function outcomeResult(outcome: ShipPaidOrderOutcome, locale: Locale): RetryShipmentResult {
  const { ok, key } = OUTCOME_RESULTS[outcome];

  return { ok, message: t(locale, key) };
}

/** The merchant waits for the answer: one quick retry at most. */
const RETRY_TUNING: TassiClientTuning = { timeoutMs: 4000, maxRetries: 1 };

const logger = createLogger("orders/retry");

export async function retryShipment(
  admin: ShopifyAdmin,
  shop: string,
  shipmentId: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<RetryShipmentResult> {
  const shipment = Number.isInteger(shipmentId) ? await findShopShipment(shop, shipmentId) : null;
  if (!shipment) return { ok: false, message: t(locale, "retry.not_found") };
  if (!isRetryable(shipment)) return { ok: false, message: t(locale, "retry.not_retryable") };

  const order = await fetchOrder(admin, shipment.shopifyOrderId);
  if (!order) return { ok: false, message: t(locale, "retry.order_gone") };

  const queue = await removeIdlePaidOrder(shop, shipment.shopifyOrderId);
  if (queue === "locked") return { ok: true, message: t(locale, "retry.in_progress") };
  if (queue === "removed") {
    await queuePaidOrder(shop, order);
    wakePaidOrderQueue();
    return { ok: true, message: t(locale, "retry.queued") };
  }

  if (endedBeforePickup(shipment)) {
    const released = await releaseEndedShipment(shop, shipment);
    if (!released) return outcomeResult("retry_later", locale);
    await startOverWithNewShipment(shipment.id);
  } else {
    await startNewAttempt(shipment.id);
  }

  const outcome = await shipPaidOrder(shop, order, (variantIds) => findHsCodes(admin, variantIds), RETRY_TUNING);
  if (outcome === "retry_later") {
    await queuePaidOrder(shop, order);
    wakePaidOrderQueue();
  }

  return outcomeResult(outcome, locale);
}

/**
 * Cancels the ended shipment on Tassi so its funds are released before a new one is paid.
 * A refusal means there is nothing left to cancel; only a transient failure stops the retry.
 */
async function releaseEndedShipment(shop: string, shipment: TassiShipment): Promise<boolean> {
  if (shipment.tassiStatus === "cancelled" || shipment.tassiShipmentId === null) return true;

  try {
    const { client } = await tassiContextForShop(shop);
    await client.shipments.cancel(shipment.tassiShipmentId, {
      reason: "Refused by the carrier, replaced by a new shipment",
      idempotencyKey: IdempotencyKey.forOrder(shipment.shopifyOrderId, "release", shipment.attempt),
    });
    return true;
  } catch (error) {
    if (isTemporaryTassiFailure(error)) return false;

    logger.info(
      `${shop}: ${shipment.orderName}: cancellation of Tassi shipment ${shipment.tassiShipmentId} refused ` +
        `(${errorMessage(error)}), creating a new shipment anyway`,
    );
    return true;
  }
}
