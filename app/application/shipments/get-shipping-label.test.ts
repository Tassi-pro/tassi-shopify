import { beforeEach, describe, expect, it, vi } from "vitest";

import { TassiNetworkError } from "../../infrastructure/tassi/errors";

const findShopShipment = vi.hoisted(() => vi.fn());
const latestLabel = vi.hoisted(() => vi.fn());

vi.mock("../../infrastructure/persistence/shipment.repository.server", () => ({ findShopShipment }));
vi.mock("../shop-settings/shop-settings.server", () => ({
  tassiContextForShop: async () => ({ client: { latestLabel } }),
}));

const { getShippingLabel } = await import("./get-shipping-label.server");

const SHOP = "shop.myshopify.com";
const confirmed = { id: 7, orderName: "#1042", status: "confirmed", tassiShipmentId: 346 };

describe("getShippingLabel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the fresh PDF link", async () => {
    findShopShipment.mockResolvedValue(confirmed);
    latestLabel.mockResolvedValue({ id: 2, status: "generated", download_url: "https://x/2.pdf" });

    expect(await getShippingLabel(SHOP, 7)).toEqual({
      status: "ready",
      orderName: "#1042",
      downloadUrl: "https://x/2.pdf",
    });
    expect(latestLabel).toHaveBeenCalledWith(346);
  });

  it("says when the label is not generated yet", async () => {
    findShopShipment.mockResolvedValue(confirmed);
    latestLabel.mockResolvedValue(null);

    expect((await getShippingLabel(SHOP, 7)).status).toBe("not_ready");
  });

  it("does not ask Tassi for a cancelled or failed shipment", async () => {
    findShopShipment.mockResolvedValue({ ...confirmed, status: "cancelled" });

    expect(await getShippingLabel(SHOP, 7)).toEqual({
      status: "unavailable",
      orderName: "#1042",
      reason: "L'expédition a été annulée.",
    });
    expect(latestLabel).not.toHaveBeenCalled();
  });

  it("does not ask Tassi for a shipment the carrier refused", async () => {
    findShopShipment.mockResolvedValue({ ...confirmed, tassiStatus: "route_rejected" });

    expect((await getShippingLabel(SHOP, 7)).status).toBe("unavailable");
    expect(latestLabel).not.toHaveBeenCalled();
  });

  it("hides another shop's shipment", async () => {
    findShopShipment.mockResolvedValue(null);

    expect(await getShippingLabel(SHOP, 7)).toEqual({ status: "not_found" });
  });

  it("reports Tassi being unreachable", async () => {
    findShopShipment.mockResolvedValue(confirmed);
    latestLabel.mockRejectedValue(new TassiNetworkError("timeout"));

    expect((await getShippingLabel(SHOP, 7)).status).toBe("unreachable");
  });
});
