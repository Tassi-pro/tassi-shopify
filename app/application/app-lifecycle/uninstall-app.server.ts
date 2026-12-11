/**
 * Use case: the merchant uninstalled the app.
 *
 * The API key and the shipments are kept: a merchant who reinstalls within 48 h gets
 * their settings back. Full erasure happens on the GDPR shop/redact webhook.
 */
import { deleteSessions } from "../../infrastructure/persistence/shop-data.repository.server";
import { clearCarrierService } from "../../infrastructure/persistence/shop-settings.repository.server";
import { removeTassiWebhook } from "../tassi-webhook/tassi-webhook-endpoint.server";

export async function uninstallApp(shop: string): Promise<void> {
  await removeTassiWebhook(shop);

  // Shopify deleted the Carrier Service: it must be recreated if the app is reinstalled.
  await clearCarrierService(shop);

  await deleteSessions(shop);
}
