import { describe, expect, it, vi } from "vitest";

import { fetchOrder } from "./order.gateway.server";
import type { ShopifyAdmin } from "./types";

function lineItem(title: string) {
  return {
    title,
    currentQuantity: 1,
    requiresShipping: true,
    originalUnitPriceSet: { shopMoney: { amount: "10.00" } },
    variant: null,
  };
}

function page(titles: string[], endCursor: string | null) {
  return { nodes: titles.map(lineItem), pageInfo: { hasNextPage: endCursor !== null, endCursor } };
}

function adminAnswering(...answers: unknown[]): { admin: ShopifyAdmin; graphql: ReturnType<typeof vi.fn> } {
  const graphql = vi.fn();
  for (const data of answers) graphql.mockResolvedValueOnce({ json: async () => ({ data }) });

  return { admin: { graphql } as unknown as ShopifyAdmin, graphql };
}

const ORDER = {
  legacyResourceId: "1001",
  name: "#1001",
  email: null,
  phone: null,
  currencyCode: "EUR",
  cancelledAt: null,
  shippingLines: { nodes: [] },
  shippingAddress: null,
};

describe("fetchOrder", () => {
  it("follows the cursor to read every line item", async () => {
    const { admin, graphql } = adminAnswering(
      { order: { ...ORDER, lineItems: page(["A", "B"], "cursor-1") } },
      { order: { lineItems: page(["C"], "cursor-2") } },
      { order: { lineItems: page(["D"], null) } },
    );

    const order = await fetchOrder(admin, "1001");

    expect(order?.line_items?.map((item) => item.title)).toEqual(["A", "B", "C", "D"]);
    expect(graphql).toHaveBeenCalledTimes(3);
    expect(graphql.mock.calls[1][1]).toEqual({
      variables: { id: "gid://shopify/Order/1001", after: "cursor-1" },
    });
  });

  it("makes a single call when the order fits in one page", async () => {
    const { admin, graphql } = adminAnswering({ order: { ...ORDER, lineItems: page(["A"], null) } });

    expect((await fetchOrder(admin, "1001"))?.line_items).toHaveLength(1);
    expect(graphql).toHaveBeenCalledTimes(1);
  });

  it("returns null when the order no longer exists", async () => {
    const { admin } = adminAnswering({ order: null });

    expect(await fetchOrder(admin, "1001")).toBeNull();
  });
});
