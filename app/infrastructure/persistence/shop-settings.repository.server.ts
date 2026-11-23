/**
 * Storage of each shop's Tassi settings (ShopSettings table).
 *
 * The API key and the Tassi webhook secret are encrypted before they reach the database
 * and decrypted on read: callers only ever handle plain values, and must never send them
 * to the browser.
 */
import prisma from "../../db.server";
import { parseTassiEnvironment, type TassiEnvironment } from "../../domain/tassi-environment";
import { defaultTassiEnvironment } from "../config/env.server";
import { decryptSecret, encryptSecret } from "../crypto/secret-cipher.server";

export interface ShopSettings {
  shop: string;
  environment: TassiEnvironment;
  /** Plain API key. Server side only. */
  apiKey: string | null;
  pickupPointId: number | null;
  carrierServiceId: string | null;
  carrierCallbackUrl: string | null;
  /** Rate shown at checkout when Tassi does not answer in time, in cents. null: none. */
  fallbackRateCents: number | null;
  /** Webhook endpoint registered on the shop's Tassi account, null when there is none. */
  tassiWebhook: TassiWebhookRegistration | null;
}

export interface TassiWebhookRegistration {
  id: number;
  /** Plain signing secret. Server side only. */
  secret: string;
  url: string | null;
}

/** Only the fields that are present are written. */
export interface ShopSettingsPatch {
  apiKey?: string;
  pickupPointId?: number;
  environment?: TassiEnvironment;
  carrierServiceId?: string | null;
  carrierCallbackUrl?: string | null;
  fallbackRateCents?: number | null;
  tassiWebhookId?: number | null;
  tassiWebhookSecret?: string | null;
  tassiWebhookUrl?: string | null;
}

/** Returns the shop's settings, with defaults when the shop has saved nothing yet. */
export async function findShopSettings(shop: string): Promise<ShopSettings> {
  const row = await prisma.shopSettings.findUnique({ where: { shop } });

  return {
    shop,
    environment: parseTassiEnvironment(row?.environment) ?? defaultTassiEnvironment(),
    apiKey: row?.apiKeyEncrypted ? decryptSecret(row.apiKeyEncrypted) : null,
    pickupPointId: row?.pickupPointId ?? null,
    carrierServiceId: row?.carrierServiceId ?? null,
    carrierCallbackUrl: row?.carrierCallbackUrl ?? null,
    fallbackRateCents: row?.fallbackRateCents ?? null,
    tassiWebhook:
      row?.tassiWebhookId != null && row.tassiWebhookSecretEncrypted
        ? {
            id: row.tassiWebhookId,
            secret: decryptSecret(row.tassiWebhookSecretEncrypted),
            url: row.tassiWebhookUrl,
          }
        : null,
  };
}

export async function saveShopSettings(shop: string, patch: ShopSettingsPatch): Promise<void> {
  const { apiKey, tassiWebhookSecret, ...rest } = withoutUndefined(patch);
  const data = {
    ...rest,
    ...(apiKey !== undefined ? { apiKeyEncrypted: encryptSecret(apiKey.trim()) } : {}),
    ...(tassiWebhookSecret !== undefined
      ? { tassiWebhookSecretEncrypted: tassiWebhookSecret === null ? null : encryptSecret(tassiWebhookSecret) }
      : {}),
  };

  await prisma.shopSettings.upsert({
    where: { shop },
    create: { shop, environment: defaultTassiEnvironment(), ...data },
    update: data,
  });
}

/** Forgets the Tassi webhook endpoint. Does nothing when the shop has no settings. */
export async function clearTassiWebhook(shop: string): Promise<void> {
  await prisma.shopSettings.updateMany({
    where: { shop },
    data: { tassiWebhookId: null, tassiWebhookSecretEncrypted: null, tassiWebhookUrl: null },
  });
}

/** Forgets the Carrier Service, which Shopify deletes on uninstall. Does nothing when the shop has no settings. */
export async function clearCarrierService(shop: string): Promise<void> {
  await prisma.shopSettings.updateMany({
    where: { shop },
    data: { carrierServiceId: null, carrierCallbackUrl: null },
  });
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
