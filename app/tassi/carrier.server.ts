/**
 * Déclaration du Carrier Service auprès de Shopify : c'est ce qui fait apparaître
 * les tarifs Tassi au moment du paiement.
 *
 * Shopify refuse la création si le forfait de la boutique ne le permet pas
 * (Basic, Starter…). On renvoie alors un message clair pour le marchand.
 */
import type { authenticate } from "../shopify.server";
import { getShopSettings, saveShopSettings } from "./settings.server";

type AdminContext = Awaited<ReturnType<typeof authenticate.admin>>["admin"];

export type CarrierServiceResult = { ok: true; id: string } | { ok: false; message: string };

const CARRIER_NAME = "Tassi";

interface UserError {
  field?: string[] | null;
  message: string;
}

/** L'adresse que Shopify appellera pour obtenir les tarifs (route créée à l'étape 5). */
export function carrierCallbackUrl(): string {
  const base = process.env.SHOPIFY_APP_URL;
  if (!base) throw new Error("SHOPIFY_APP_URL n'est pas définie.");

  return `${base.replace(/\/+$/, "")}/carrier-service`;
}

/**
 * Crée le Carrier Service de la boutique, ou met à jour son adresse si elle a changé.
 * Sans effet si tout est déjà à jour : on peut l'appeler souvent.
 */
export async function ensureCarrierService(admin: AdminContext, shop: string): Promise<CarrierServiceResult> {
  const settings = await getShopSettings(shop);
  const callbackUrl = carrierCallbackUrl();

  // 1. Déjà déclaré avec la bonne adresse : rien à faire.
  if (settings.carrierServiceId && settings.carrierCallbackUrl === callbackUrl) {
    return { ok: true, id: settings.carrierServiceId };
  }

  // 2. Déjà déclaré, mais l'adresse a changé (nouveau tunnel, nouvel hébergement) : mise à jour.
  if (settings.carrierServiceId) {
    const response = await admin.graphql(
      `#graphql
      mutation CarrierServiceUpdate($input: DeliveryCarrierServiceUpdateInput!) {
        carrierServiceUpdate(input: $input) {
          carrierService { id callbackUrl active }
          userErrors { field message }
        }
      }`,
      { variables: { input: { id: settings.carrierServiceId, callbackUrl, active: true } } },
    );
    const json = (await response.json()) as {
      data?: { carrierServiceUpdate?: { carrierService?: { id: string } | null; userErrors: UserError[] } };
    };
    const updated = json.data?.carrierServiceUpdate;

    if (updated?.carrierService && updated.userErrors.length === 0) {
      await saveShopSettings(shop, { carrierCallbackUrl: callbackUrl });
      return { ok: true, id: updated.carrierService.id };
    }
    // Sinon : le service a sans doute été supprimé côté Shopify. On le recrée ci-dessous.
  }

  // 3. Création.
  const response = await admin.graphql(
    `#graphql
    mutation CarrierServiceCreate($input: DeliveryCarrierServiceCreateInput!) {
      carrierServiceCreate(input: $input) {
        carrierService { id name callbackUrl active }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        input: {
          name: CARRIER_NAME,
          callbackUrl,
          supportsServiceDiscovery: true, // permet au marchand de tester les tarifs depuis son admin
          active: true,
        },
      },
    },
  );
  const json = (await response.json()) as {
    data?: { carrierServiceCreate?: { carrierService?: { id: string } | null; userErrors: UserError[] } };
    errors?: Array<{ message: string }>;
  };
  const created = json.data?.carrierServiceCreate;

  if (!created?.carrierService || created.userErrors.length > 0) {
    const reason =
      created?.userErrors.map((e) => e.message).join(" ") ??
      json.errors?.map((e) => e.message).join(" ") ??
      "raison inconnue";

    await saveShopSettings(shop, { carrierServiceId: null, carrierCallbackUrl: null });

    return {
      ok: false,
      message:
        "Shopify n'a pas activé le calcul des frais de port Tassi au paiement. " +
        "Cette fonction demande le forfait Shopify Grow ou supérieur, ou l'option « Carrier Service » " +
        `ajoutée à votre forfait. Réponse de Shopify : ${reason}`,
    };
  }

  await saveShopSettings(shop, { carrierServiceId: created.carrierService.id, carrierCallbackUrl: callbackUrl });

  return { ok: true, id: created.carrierService.id };
}
