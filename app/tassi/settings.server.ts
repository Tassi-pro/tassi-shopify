import prisma from "../db.server";
import { TassiClient } from "./client.server";
import { defaultTassiEnvironment, tassiBaseUrl, type TassiEnvironment } from "./config.server";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import { TassiError } from "./errors";

export interface ShopSettingsView {
  shop: string;
  environment: TassiEnvironment;
  apiKeyMasked: string | null;
  pickupPointId: number | null;
  carrierServiceId: string | null;
  carrierCallbackUrl: string | null;
  configured: boolean;
}

/** La boutique n'a pas encore saisi sa clé API ou son point de collecte. */
export class ShopNotConfiguredError extends TassiError { }

function asEnvironment(value: string | null | undefined): TassiEnvironment {
  return value === "production" ? "production" : value === "sandbox" ? "sandbox" : defaultTassiEnvironment();
}

export async function getShopSettings(shop: string): Promise<ShopSettingsView> {
  const row = await prisma.shopSettings.findUnique({ where: { shop } });
  const apiKey = row?.apiKeyEncrypted ? decryptSecret(row.apiKeyEncrypted) : null;

  return {
    shop,
    environment: asEnvironment(row?.environment),
    apiKeyMasked: apiKey ? maskSecret(apiKey) : null,
    pickupPointId: row?.pickupPointId ?? null,
    carrierServiceId: row?.carrierServiceId ?? null,
    carrierCallbackUrl: row?.carrierCallbackUrl ?? null,
    configured: Boolean(apiKey && row?.pickupPointId),
  };
}

/** Clé API en clair, pour un usage côté serveur uniquement. Ne jamais l'envoyer à la page. */
export async function getShopApiKey(shop: string): Promise<string | null> {
  const row = await prisma.shopSettings.findUnique({ where: { shop } });

  return row?.apiKeyEncrypted ? decryptSecret(row.apiKeyEncrypted) : null;
}

/** Enregistre uniquement les champs fournis. La clé API est chiffrée avant d'aller en base. */
export async function saveShopSettings(
  shop: string,
  input: {
    apiKey?: string;
    pickupPointId?: number;
    environment?: TassiEnvironment;
    carrierServiceId?: string | null;
    carrierCallbackUrl?: string | null;
  },
): Promise<void> {
  const data: {
    apiKeyEncrypted?: string;
    pickupPointId?: number;
    environment?: string;
    carrierServiceId?: string | null;
    carrierCallbackUrl?: string | null;
  } = {};
  if (input.apiKey !== undefined) data.apiKeyEncrypted = encryptSecret(input.apiKey.trim());
  if (input.pickupPointId !== undefined) data.pickupPointId = input.pickupPointId;
  if (input.environment !== undefined) data.environment = input.environment;
  if (input.carrierServiceId !== undefined) data.carrierServiceId = input.carrierServiceId;
  if (input.carrierCallbackUrl !== undefined) data.carrierCallbackUrl = input.carrierCallbackUrl;

  await prisma.shopSettings.upsert({
    where: { shop },
    create: { shop, environment: defaultTassiEnvironment(), ...data },
    update: data,
  });
}

/** Crée le client Tassi d'une boutique, avec sa clé et son environnement. */
export async function tassiClientForShop(
  shop: string,
  overrides: { timeoutMs?: number; maxRetries?: number } = {},
): Promise<{
  client: TassiClient;
  pickupPointId: number;
  environment: TassiEnvironment;
}> {
  const row = await prisma.shopSettings.findUnique({ where: { shop } });
  if (!row?.apiKeyEncrypted || !row.pickupPointId) {
    throw new ShopNotConfiguredError(
      `La boutique ${shop} n'a pas encore configuré sa clé API Tassi et son point de collecte.`,
    );
  }

  const environment = asEnvironment(row.environment);

  return {
    client: new TassiClient({
      apiKey: decryptSecret(row.apiKeyEncrypted),
      baseUrl: tassiBaseUrl(environment),
      ...overrides,
    }),
    pickupPointId: row.pickupPointId,
    environment,
  };
}

/** Supprime les réglages d'une boutique (utilisé par le webhook RGPD shop/redact, étape 8). */
export async function deleteShopSettings(shop: string): Promise<void> {
  await prisma.shopSettings.deleteMany({ where: { shop } });
}
