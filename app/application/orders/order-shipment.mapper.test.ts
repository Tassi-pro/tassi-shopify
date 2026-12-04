import { describe, expect, it } from "vitest";

import type { ShopifyOrder } from "../../infrastructure/shopify/types";
import {
  orderToShipmentParams,
  productsWithoutHsCode,
  shippedVariantIds,
  tassiOptionFromOrder,
} from "./order-shipment.mapper";

// Same structure as order #1001 received by the webhook (fake data).
const ORDER: ShopifyOrder = {
  id: 19021408370887,
  name: "#1001",
  email: "client@example.com",
  currency: "EUR",
  shipping_lines: [{ code: "tassi_economy", title: "Tassi Economy", source: "Tassi", price: "3.59" }],
  shipping_address: {
    first_name: "Ricardo",
    last_name: "Murphy",
    address1: "Rue 12.150",
    address2: null,
    city: "Cotonou",
    country_code: "BJ",
    phone: "+2290196493732",
    latitude: 6.3654,
    longitude: 2.4183,
  },
  line_items: [{ title: "Tassi-product", quantity: 1, grams: 500, price: "75.00", requires_shipping: true }],
};

describe("delivery method", () => {
  it("recognizes a Tassi option", () => {
    expect(tassiOptionFromOrder(ORDER)).toBe("economy");
  });

  it("ignores an order delivered another way", () => {
    expect(tassiOptionFromOrder({ ...ORDER, shipping_lines: [{ code: "Standard", source: "shopify" }] })).toBeNull();
    expect(tassiOptionFromOrder({ ...ORDER, shipping_lines: [] })).toBeNull();
  });
});

describe("order → shipment", () => {
  it("builds the Tassi shipment", () => {
    expect(orderToShipmentParams(ORDER, 109)).toEqual({
      params: {
        pickup_point_id: 109,
        customer: {
          firstname: "Ricardo",
          lastname: "Murphy",
          email: "client@example.com",
          phone_prefix: "+229",
          phone_number: "0196493732",
          address: "Rue 12.150",
          country_code: "BJ",
          city: "Cotonou",
          latitude: 6.3654,
          longitude: 2.4183,
        },
        package: {
          description: "Order #1001",
          weight: 0.5,
          currency: "EUR",
          order_reference: "#1001",
          items: [{ description: "Tassi-product", quantity: 1, unit_value: 75 }],
        },
      },
    });
  });

  it("does not ship non-physical items", () => {
    const order = {
      ...ORDER,
      line_items: [
        ...ORDER.line_items!,
        { title: "Gift card", quantity: 1, grams: 0, price: "20.00", requires_shipping: false },
      ],
    };

    const result = orderToShipmentParams(order, 109);

    expect("params" in result && result.params.package.items).toHaveLength(1);
  });

  it("flags a missing phone number", () => {
    const order = { ...ORDER, phone: null, shipping_address: { ...ORDER.shipping_address!, phone: null } };

    expect(orderToShipmentParams(order, 109)).toEqual({
      problems: ["The customer phone number is missing: make it required at checkout."],
    });
  });

  it("flags all the problems at once", () => {
    const order = { ...ORDER, currency: "USD", email: null, line_items: [] };

    const result = orderToShipmentParams(order, 109);

    expect("problems" in result && result.problems).toHaveLength(3);
  });

  it("works without GPS coordinates", () => {
    const order = { ...ORDER, shipping_address: { ...ORDER.shipping_address!, latitude: null, longitude: null } };

    const result = orderToShipmentParams(order, 109);

    expect("params" in result && result.params.customer).not.toHaveProperty("latitude");
  });
});

describe("HS codes", () => {
  const WITH_VARIANTS: ShopifyOrder = {
    ...ORDER,
    line_items: [
      { variant_id: 11, title: "Coffee", quantity: 2, grams: 250, price: "8.00", requires_shipping: true },
      { variant_id: 22, title: "Tasse", quantity: 1, grams: 300, price: "12.00", requires_shipping: true },
      { variant_id: 33, title: "Gift card", quantity: 1, grams: 0, price: "20.00", requires_shipping: false },
    ],
  };
  const CODES = new Map([["11", "090111"]]);

  it("adds the HS code to the items that have one", () => {
    const mapped = orderToShipmentParams(WITH_VARIANTS, 109, CODES);

    expect("params" in mapped && mapped.params.package.items).toEqual([
      { description: "Coffee", quantity: 2, unit_value: 8, hs_code: "090111" },
      { description: "Tasse", quantity: 1, unit_value: 12 },
    ]);
  });

  it("lists the shipped products without HS code", () => {
    expect(productsWithoutHsCode(WITH_VARIANTS, CODES)).toEqual(["Tasse"]);
  });

  it("looks up only the shipped variants", () => {
    expect(shippedVariantIds(WITH_VARIANTS)).toEqual(["11", "22"]);
  });
});
