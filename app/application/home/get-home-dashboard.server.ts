/**
 * Read side of the home page: what is left to set up, where the shipments stand,
 * and how much money is left on the Tassi wallet.
 */
import { DEFAULT_LOCALE, t, type Locale } from "../../i18n";
import { createLogger } from "../../infrastructure/logging/logger.server";
import { countShipmentsByStatus } from "../../infrastructure/persistence/shipment.repository.server";
import { findShopSettings, type ShopSettings } from "../../infrastructure/persistence/shop-settings.repository.server";
import type { TassiClientTuning } from "../../infrastructure/tassi/client.server";
import { isShopConfigured, tassiContextForShop } from "../shop-settings/shop-settings.server";
import { summarizeShipments, type ShipmentSummary } from "../shipments/shipment-bucket";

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

/** The home page must open fast, even when Tassi is slow. */
const WALLET_TUNING: TassiClientTuning = { timeoutMs: 3000, maxRetries: 0 };

const logger = createLogger("home");

export async function getHomeDashboard(shop: string, locale: Locale = DEFAULT_LOCALE): Promise<HomeDashboard> {
  const settings = await findShopSettings(shop);
  const configured = isShopConfigured(settings);

  const [counts, wallet] = await Promise.all([
    countShipmentsByStatus(shop),
    configured ? loadWallet(shop) : Promise.resolve(null),
  ]);

  return { configured, setup: setupSteps(settings, locale), shipments: summarizeShipments(counts), wallet };
}

function setupSteps(settings: ShopSettings, locale: Locale): SetupStep[] {
  return [
    {
      label: t(locale, "home.setup.api_key"),
      done: settings.apiKey !== null,
      hint: t(locale, "home.setup.api_key.hint"),
    },
    {
      label: t(locale, "home.setup.pickup_point"),
      done: settings.pickupPointId !== null,
      hint: t(locale, "home.setup.pickup_point.hint"),
    },
    {
      label: t(locale, "home.setup.checkout_rates"),
      done: settings.carrierServiceId !== null,
      hint: t(locale, "home.setup.checkout_rates.hint"),
    },
    {
      label: t(locale, "home.setup.tracking"),
      done: settings.tassiWebhook !== null,
      hint: t(locale, "home.setup.tracking.hint"),
    },
  ];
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
