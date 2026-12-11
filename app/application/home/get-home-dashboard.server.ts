/**
 * Read side of the home page: what is left to set up, where the shipments stand,
 * and how much money is left on the Tassi wallet.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";
import { createLogger } from "../../infrastructure/logging/logger.server";
import { countShipmentsByStatus } from "../../infrastructure/persistence/shipment.repository.server";
import type { ShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isShopConfigured, tassiContextForShop } from "../shop-settings/shop-settings.server";
import type { ShipmentSummary } from "../shipments/shipment-bucket";
import { summarizeShipments } from "../shipments/shipment-bucket.server";

export interface SetupStep {
  label: string;
  done: boolean;
  /** What to do when the step is not done. */
  hint: string;
}

export interface WalletView {
  available: string;
  held: string;
  currency: string;
}

export interface HomeDashboard {
  configured: boolean;
  setup: SetupStep[];
  shipments: ShipmentSummary;
  /** null when the shop is not configured or Tassi could not be reached. */
  wallet: WalletView | null;
}

/** The checklist: each step has a label and a hint under `home.setup.<key>`. */
const SETUP_STEPS = [
  { key: "api_key", done: (settings: ShopSettings) => settings.apiKey !== null },
  { key: "pickup_point", done: (settings: ShopSettings) => settings.pickupPointId !== null },
  { key: "checkout_rates", done: (settings: ShopSettings) => settings.carrierServiceId !== null },
  { key: "tracking", done: (settings: ShopSettings) => settings.tassiWebhook !== null },
] as const;

/** The home page must open fast, even when Tassi is slow. */
const WALLET_TUNING: TassiClientTuning = { timeoutMs: 3000, maxRetries: 0 };

const logger = createLogger("home");

export async function getHomeDashboard(
  shop: string,
  settings: ShopSettings,
  locale: Locale = DEFAULT_LOCALE,
): Promise<HomeDashboard> {
  const configured = isShopConfigured(settings);

  const [counts, wallet] = await Promise.all([
    countShipmentsByStatus(shop),
    configured ? loadWallet(shop) : Promise.resolve(null),
  ]);

  const setup = SETUP_STEPS.map(({ key, done }) => ({
    label: t(locale, `home.setup.${key}`),
    done: done(settings),
    hint: t(locale, `home.setup.${key}.hint`),
  }));

  return { configured, setup, shipments: summarizeShipments(counts), wallet };
}

async function loadWallet(shop: string): Promise<WalletView | null> {
  try {
    const { client } = await tassiContextForShop(shop, WALLET_TUNING);
    const { wallet } = await client.wallet.get();

    return {
      available: String(wallet.available_balance ?? "0.00"),
      held: String(wallet.held_amount ?? "0.00"),
      currency: String(wallet.currency ?? "EUR"),
    };
  } catch (error) {
    logger.warn(`${shop}: wallet balance unavailable:`, error);
    return null;
  }
}
