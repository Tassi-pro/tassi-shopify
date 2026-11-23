/**
 * Read side of the home page: what is left to set up, where the shipments stand,
 * and how much money is left on the Tassi wallet.
 */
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

export async function getHomeDashboard(shop: string): Promise<HomeDashboard> {
  const settings = await findShopSettings(shop);
  const configured = isShopConfigured(settings);

  const [counts, wallet] = await Promise.all([
    countShipmentsByStatus(shop),
    configured ? loadWallet(shop) : Promise.resolve(null),
  ]);

  return { configured, setup: setupSteps(settings), shipments: summarizeShipments(counts), wallet };
}

function setupSteps(settings: ShopSettings): SetupStep[] {
  return [
    {
      label: "Clé API Tassi",
      done: settings.apiKey !== null,
      hint: "Saisissez votre clé secrète dans les réglages.",
    },
    {
      label: "Point de collecte",
      done: settings.pickupPointId !== null,
      hint: "Indiquez où les transporteurs récupèrent vos colis.",
    },
    {
      label: "Tarifs Tassi au paiement",
      done: settings.carrierServiceId !== null,
      hint: "S'activent à l'enregistrement des réglages, si votre forfait Shopify le permet.",
    },
    {
      label: "Suivi automatique des colis",
      done: settings.tassiWebhook !== null,
      hint: "S'active à l'enregistrement des réglages.",
    },
  ];
}

async function loadWallet(shop: string): Promise<WalletView | null> {
  try {
    const { client } = await tassiContextForShop(shop, WALLET_TUNING);
    const { wallet } = await client.getWallet();

    return {
      available: String(wallet.available_balance ?? "0.00"),
      held: String(wallet.held_amount ?? "0.00"),
      currency: String(wallet.currency ?? "EUR"),
    };
  } catch (error) {
    logger.warn(`${shop} : solde du wallet indisponible :`, error);
    return null;
  }
}
