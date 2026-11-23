/**
 * Customs information of products, as entered by the merchant in Shopify
 * (product page › Shipping › Customs information). Requires read_products.
 */
import { shopifyGraphql } from "./graphql.server";
import type { ShopifyAdmin } from "./types";

const HS_CODES_QUERY = `#graphql
  query TassiHsCodes($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        legacyResourceId
        inventoryItem { harmonizedSystemCode }
      }
    }
  }`;

/** HS code of each variant that has one, keyed by variant ID ("44012345"). */
export async function findHsCodes(admin: ShopifyAdmin, variantIds: string[]): Promise<Map<string, string>> {
  if (variantIds.length === 0) return new Map();

  const { nodes } = await shopifyGraphql<{
    nodes: Array<{ legacyResourceId?: string; inventoryItem?: { harmonizedSystemCode: string | null } } | null>;
  }>(admin, HS_CODES_QUERY, { ids: variantIds.map((id) => `gid://shopify/ProductVariant/${id}`) });

  const codes = new Map<string, string>();
  for (const node of nodes) {
    const code = node?.inventoryItem?.harmonizedSystemCode?.trim();
    if (node?.legacyResourceId && code) codes.set(node.legacyResourceId, code);
  }

  return codes;
}
