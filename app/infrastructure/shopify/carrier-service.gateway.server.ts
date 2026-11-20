/**
 * Shopify Admin GraphQL calls that declare the Tassi Carrier Service.
 *
 * The Carrier Service is what makes Shopify call the app for rates at checkout.
 */
import type { ShopifyAdmin } from "./types";

export type CarrierServiceMutationResult = { ok: true; id: string } | { ok: false; reason: string };

interface UserError {
  field?: string[] | null;
  message: string;
}

interface MutationPayload {
  carrierService?: { id: string } | null;
  userErrors: UserError[];
}

interface GraphqlResponse<TKey extends string> {
  data?: Partial<Record<TKey, MutationPayload>>;
  errors?: Array<{ message: string }>;
}

const UNKNOWN_REASON = "raison inconnue";

const CREATE_MUTATION = `#graphql
  mutation CarrierServiceCreate($input: DeliveryCarrierServiceCreateInput!) {
    carrierServiceCreate(input: $input) {
      carrierService { id name callbackUrl active }
      userErrors { field message }
    }
  }`;

const UPDATE_MUTATION = `#graphql
  mutation CarrierServiceUpdate($input: DeliveryCarrierServiceUpdateInput!) {
    carrierServiceUpdate(input: $input) {
      carrierService { id callbackUrl active }
      userErrors { field message }
    }
  }`;

export async function createCarrierService(
  admin: ShopifyAdmin,
  input: { name: string; callbackUrl: string },
): Promise<CarrierServiceMutationResult> {
  const response = await admin.graphql(CREATE_MUTATION, {
    variables: {
      input: {
        ...input,
        // Lets the merchant test the rates from the Shopify admin.
        supportsServiceDiscovery: true,
        active: true,
      },
    },
  });

  return readMutationResult((await response.json()) as GraphqlResponse<"carrierServiceCreate">, "carrierServiceCreate");
}

export async function updateCarrierServiceCallback(
  admin: ShopifyAdmin,
  input: { id: string; callbackUrl: string },
): Promise<CarrierServiceMutationResult> {
  const response = await admin.graphql(UPDATE_MUTATION, { variables: { input: { ...input, active: true } } });

  return readMutationResult((await response.json()) as GraphqlResponse<"carrierServiceUpdate">, "carrierServiceUpdate");
}

function readMutationResult<TKey extends string>(json: GraphqlResponse<TKey>, key: TKey): CarrierServiceMutationResult {
  const payload = json.data?.[key];
  const userErrors = payload?.userErrors ?? [];

  if (payload?.carrierService && userErrors.length === 0) {
    return { ok: true, id: payload.carrierService.id };
  }

  return { ok: false, reason: failureReason(userErrors, json.errors) };
}

function failureReason(userErrors: UserError[], topLevelErrors: Array<{ message: string }> = []): string {
  const messages = userErrors.length > 0 ? userErrors : topLevelErrors;

  return messages.map((error) => error.message).join(" ") || UNKNOWN_REASON;
}
