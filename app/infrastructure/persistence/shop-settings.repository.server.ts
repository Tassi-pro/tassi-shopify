/**
 * Storage of each shop's Tassi settings (ShopSettings table).
 *
 * The API key is encrypted before it reaches the database and decrypted on read:
 * callers only ever handle the plain key, and must never send it to the browser.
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
}

/** Only the fields that are present are written. */
export interface ShopSettingsPatch {
  apiKey?: string;
  pickupPointId?: number;
  environment?: TassiEnvironment;
  carrierServiceId?: string | null;
  carrierCallbackUrl?: string | null;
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
  };
}

export async function saveShopSettings(shop: string, patch: ShopSettingsPatch): Promise<void> {
  const { apiKey, ...rest } = withoutUndefined(patch);
  const data = { ...rest, ...(apiKey !== undefined ? { apiKeyEncrypted: encryptSecret(apiKey.trim()) } : {}) };

  await prisma.shopSettings.upsert({
    where: { shop },
    create: { shop, environment: defaultTassiEnvironment(), ...data },
    update: data,
  });
}

/** Deletes a shop's settings (for the GDPR shop/redact webhook). */
export async function deleteShopSettings(shop: string): Promise<void> {
  await prisma.shopSettings.deleteMany({ where: { shop } });
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
