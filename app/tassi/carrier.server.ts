/**
 * Enregistre (ou met à jour) le Carrier Service « Tassi » dans Shopify :
 * c'est lui qui demande nos tarifs au moment du paiement.
 */
import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";

import { getShopSettings, saveShopSettings } from "./settings.server";

const SERVICE_NAME = "Tassi";

export type CarrierResult = { ok: true } | { ok: false; message: string };

type UserErrors = Array<{ field?: string[] | null; message: string }>;

export function carrierCallbackUrl(): string {
  const base = process.env.SHOPIFY_APP_URL;
  if (!base) throw new Error("SHOPIFY_APP_URL n'est pas défini.");

  return `${base.replace(/\/$/, "")}/carrier-service`;
}

async function graphql<T>(admin: AdminApiContext, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await admin.graphql(query, { variables });
  const json = (await response.json()) as { data?: T; errors?: unknown };
  if (json.errors || !json.data) throw new Error(`Erreur GraphQL Shopify : ${JSON.stringify(json.errors)}`);

  return json.data;
}

/** Retrouve le Carrier Service « Tassi » déjà présent dans Shopify (base vidée, restaurée…). */
async function findExistingService(admin: AdminApiContext): Promise<string | null> {
  const { carrierServices } = await graphql<{
    carrierServices: { nodes: Array<{ id: string; name: string }> };
  }>(
    admin,
    `
      #graphql
      query TassiCarrierServices {
        carrierServices(first: 50) {
          nodes {
            id
            name
          }
        }
      }
    `,
  );

  return carrierServices.nodes.find((service) => service.name === SERVICE_NAME)?.id ?? null;
}

async function updateService(admin: AdminApiContext, id: string, callbackUrl: string): Promise<UserErrors> {
  const { carrierServiceUpdate } = await graphql<{ carrierServiceUpdate: { userErrors: UserErrors } }>(
    admin,
    `
      #graphql
      mutation TassiCarrierUpdate($input: DeliveryCarrierServiceUpdateInput!) {
        carrierServiceUpdate(input: $input) {
          carrierService {
            id
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
    { input: { id, callbackUrl, active: true } },
  );

  return carrierServiceUpdate.userErrors;
}

async function createService(
  admin: AdminApiContext,
  callbackUrl: string,
): Promise<{ id: string | null; errors: UserErrors }> {
  const { carrierServiceCreate } = await graphql<{
    carrierServiceCreate: { carrierService: { id: string } | null; userErrors: UserErrors };
  }>(
    admin,
    `
      #graphql
      mutation TassiCarrierCreate($input: DeliveryCarrierServiceCreateInput!) {
        carrierServiceCreate(input: $input) {
          carrierService {
            id
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
    { input: { name: SERVICE_NAME, callbackUrl, supportsServiceDiscovery: true, active: true } },
  );

  return { id: carrierServiceCreate.carrierService?.id ?? null, errors: carrierServiceCreate.userErrors };
}

/**
 * Ne fait rien si l'adresse de rappel est déjà la bonne. Sinon, dans l'ordre :
 * 1. met à jour le service connu en base ;
 * 2. retrouve un service « Tassi » existant dans Shopify et le met à jour ;
 * 3. en crée un nouveau.
 */
export async function ensureCarrierService(admin: AdminApiContext, shop: string): Promise<CarrierResult> {
  const settings = await getShopSettings(shop);
  const callbackUrl = carrierCallbackUrl();
  if (settings.carrierServiceId && settings.carrierCallbackUrl === callbackUrl) return { ok: true };

  let id = settings.carrierServiceId ?? (await findExistingService(admin));

  if (id) {
    const errors = await updateService(admin, id, callbackUrl);
    if (errors.length > 0) {
      // Service supprimé entre-temps dans Shopify : on le recrée.
      console.warn(`[carrier-service] ${shop} : mise à jour refusée (${errors.map((e) => e.message).join(" ; ")})`);
      id = null;
    }
  }

  if (!id) {
    const created = await createService(admin, callbackUrl);
    if (!created.id) {
      return {
        ok: false,
        message:
          "Shopify n'a pas activé le calcul des frais de port Tassi au paiement. Cette fonction demande le forfait " +
          "Shopify Grow ou supérieur, ou l'option « Carrier Service » ajoutée à votre forfait. Réponse de Shopify : " +
          created.errors.map((e) => e.message).join(" ; "),
      };
    }
    id = created.id;
  }

  await saveShopSettings(shop, { carrierServiceId: id, carrierCallbackUrl: callbackUrl });
  console.info(`[carrier-service] ${shop} : service ${id} actif (${callbackUrl})`);

  return { ok: true };
}
