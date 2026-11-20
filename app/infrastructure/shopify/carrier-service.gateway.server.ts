/**
 * Shopify Admin GraphQL calls that declare the Tassi Carrier Service.
 *
 * The Carrier Service is what makes Shopify call the app for rates at checkout.
 */
import { joinMessages, shopifyGraphql, type UserError } from "./graphql.server";
import type { ShopifyAdmin } from "./types";

export type CarrierServiceMutationResult = { ok: true; id: string } | { ok: false; reason: string };

interface MutationPayload {
  carrierService: { id: string } | null;
  userErrors: UserError[];
}

const UNKNOWN_REASON = "raison inconnue";

const LIST_QUERY = `#graphql
  query TassiCarrierServices {
    carrierServices(first: 50) {
      nodes { id name }
    }
  }`;

const CREATE_MUTATION = `#graphql
  mutation TassiCarrierCreate($input: DeliveryCarrierServiceCreateInput!) {
    carrierServiceCreate(input: $input) {
      carrierService { id }
      userErrors { field message }
    }
  }`;

const UPDATE_MUTATION = `#graphql
  mutation TassiCarrierUpdate($input: DeliveryCarrierServiceUpdateInput!) {
    carrierServiceUpdate(input: $input) {
      carrierService { id }
      userErrors { field message }
    }
  }`;

/** ID of the shop's Carrier Service with this name, or null. */
export async function findCarrierServiceByName(admin: ShopifyAdmin, name: string): Promise<string | null> {
  const { carrierServices } = await shopifyGraphql<{
    carrierServices: { nodes: Array<{ id: string; name: string }> };
  }>(admin, LIST_QUERY);

  return carrierServices.nodes.find((service) => service.name === name)?.id ?? null;
}

export async function createCarrierService(
  admin: ShopifyAdmin,
  input: { name: string; callbackUrl: string },
): Promise<CarrierServiceMutationResult> {
  const { carrierServiceCreate } = await shopifyGraphql<{ carrierServiceCreate: MutationPayload }>(
    admin,
    CREATE_MUTATION,
    {
      input: {
        ...input,
        // Lets the merchant test the rates from the Shopify admin.
        supportsServiceDiscovery: true,
        active: true,
      },
    },
  );

  return readMutationResult(carrierServiceCreate);
}

export async function updateCarrierServiceCallback(
  admin: ShopifyAdmin,
  input: { id: string; callbackUrl: string },
): Promise<CarrierServiceMutationResult> {
  const { carrierServiceUpdate } = await shopifyGraphql<{ carrierServiceUpdate: MutationPayload }>(
    admin,
    UPDATE_MUTATION,
    { input: { ...input, active: true } },
  );

  return readMutationResult(carrierServiceUpdate);
}

function readMutationResult(payload: MutationPayload): CarrierServiceMutationResult {
  if (payload.carrierService && payload.userErrors.length === 0) {
    return { ok: true, id: payload.carrierService.id };
  }

  return { ok: false, reason: joinMessages(payload.userErrors) || UNKNOWN_REASON };
}
