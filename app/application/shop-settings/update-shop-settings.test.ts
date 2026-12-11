import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({ findShopSettings: vi.fn(), saveShopSettings: vi.fn() }));
const webhook = vi.hoisted(() => ({ ensureTassiWebhook: vi.fn(), removeTassiWebhook: vi.fn() }));
const carrier = vi.hoisted(() => ({ ensureCarrierService: vi.fn() }));
const order: string[] = [];

vi.mock("../../infrastructure/persistence/shop-settings.repository.server", () => settings);
vi.mock("../tassi-webhook/tassi-webhook-endpoint.server", () => webhook);
vi.mock("../carrier-service/ensure-carrier-service.server", () => carrier);
vi.mock("../../infrastructure/tassi/client.server", () => ({
  createTassiClient: () => ({ pickupPoints: { get: async () => ({ pickup_point: { latitude: 1, longitude: 2 } }) } }),
}));

const { updateShopSettings } = await import("./update-shop-settings.server");

const SHOP = "shop.myshopify.com";
const ADMIN = {} as Parameters<typeof updateShopSettings>[0];
const OLD_KEY = "tassi_sec_old";
const FORM = { apiKey: "", pickupPointId: 5, environment: "sandbox" as const, fallbackRate: "" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  order.length = 0;
  settings.findShopSettings.mockResolvedValue({ apiKey: OLD_KEY, environment: "sandbox" });
  settings.saveShopSettings.mockImplementation(async () => void order.push("save"));
  webhook.removeTassiWebhook.mockImplementation(async () => void order.push("remove"));
  webhook.ensureTassiWebhook.mockResolvedValue(null);
  carrier.ensureCarrierService.mockResolvedValue({ ok: true, id: "gid://1" });
});

describe("updateShopSettings", () => {
  it("deletes the old Tassi webhook with the old credentials before saving a new key", async () => {
    const result = await updateShopSettings(ADMIN, SHOP, { ...FORM, apiKey: "tassi_sec_new" });

    expect(result.ok).toBe(true);
    expect(order).toEqual(["remove", "save"]);
  });

  it("keeps the webhook when the account does not change", async () => {
    await updateShopSettings(ADMIN, SHOP, FORM);

    expect(webhook.removeTassiWebhook).not.toHaveBeenCalled();
  });

  it("turns a Shopify failure into a warning: the settings are saved", async () => {
    carrier.ensureCarrierService.mockRejectedValue(new Error("Shopify down"));

    const result = await updateShopSettings(ADMIN, SHOP, FORM);

    expect(settings.saveShopSettings).toHaveBeenCalled();
    expect(result).toEqual({ ok: true, warnings: [expect.stringContaining("saved")] });
  });

  it("saves the fallback rate in cents, however the merchant typed it", async () => {
    for (const [typed, cents] of [
      ["5", 500],
      ["5,5", 550],
      [" 12.90 ", 1290],
      ["", null],
    ] as const) {
      settings.saveShopSettings.mockClear();

      await updateShopSettings(ADMIN, SHOP, { ...FORM, fallbackRate: typed });

      expect(settings.saveShopSettings).toHaveBeenCalledWith(
        SHOP,
        expect.objectContaining({ fallbackRateCents: cents }),
      );
    }
  });

  it("refuses an invalid fallback rate without saving", async () => {
    for (const typed of ["-3", "abc", "1.999"]) {
      const result = await updateShopSettings(ADMIN, SHOP, { ...FORM, fallbackRate: typed });

      expect(result.ok).toBe(false);
    }
    expect(settings.saveShopSettings).not.toHaveBeenCalled();
  });
});
