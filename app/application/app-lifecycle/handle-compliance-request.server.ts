/**
 * Use case: mandatory GDPR webhooks of the App Store.
 *
 * Data stored by the app: order ID and number, delivery option, Tassi tracking number.
 * No name, address, email or phone: they are sent to Tassi when the shipment is created,
 * without being kept here.
 */
import { createLogger } from "../../infrastructure/logging/logger.server";
import { deleteShipmentsForOrders } from "../../infrastructure/persistence/shipment.repository.server";
import { eraseShopData } from "../../infrastructure/persistence/shop-data.repository.server";

export interface ComplianceRequest {
  shop: string;
  topic: string;
  payload: unknown;
}

interface RedactCustomerPayload {
  orders_to_redact?: Array<number | string>;
}

const logger = createLogger("compliance");

export async function handleComplianceRequest({ shop, topic, payload }: ComplianceRequest): Promise<void> {
  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // Nothing to send: the app stores no personal data about the customer.
      logger.info(`${shop} : demande de données client, aucune donnée personnelle stockée`);
      return;

    case "CUSTOMERS_REDACT": {
      const orderIds = ((payload as RedactCustomerPayload).orders_to_redact ?? []).map(String);
      const count = await deleteShipmentsForOrders(shop, orderIds);
      logger.info(`${shop} : effacement client, ${count} expédition(s) supprimée(s)`);
      return;
    }

    case "SHOP_REDACT":
      // 48 h after uninstall: everything about the shop is erased.
      await eraseShopData(shop);
      logger.info(`${shop} : boutique effacée`);
      return;

    default:
      logger.warn(`${shop} : sujet inattendu ${topic}`);
  }
}
