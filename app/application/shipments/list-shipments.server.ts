/**
 * Read side of the "Shipments" page: the shop's latest shipments, ready to display.
 */
import { listRecentShipments } from "../../infrastructure/persistence/shipment.repository.server";
import { shipmentBadge, type ShipmentBadge } from "./shipment-badge";

const PAGE_SIZE = 100;

const OPTION_LABELS: Record<string, string> = {
  express: "Express",
  standard: "Standard",
  economy: "Économique",
};

export interface ShipmentView {
  id: number;
  shopifyOrderId: string;
  orderName: string;
  option: string;
  badge: ShipmentBadge;
  trackingNumber: string | null;
  /** Why Tassi refused the shipment; null unless it failed. */
  error: string | null;
  createdAt: string;
}

/** Only this shop's shipments, most recent first. */
export async function listShipments(shop: string): Promise<ShipmentView[]> {
  const shipments = await listRecentShipments(shop, PAGE_SIZE);

  return shipments.map((shipment) => ({
    id: shipment.id,
    shopifyOrderId: shipment.shopifyOrderId,
    orderName: shipment.orderName,
    option: OPTION_LABELS[shipment.optionType] ?? shipment.optionType,
    badge: shipmentBadge(shipment),
    trackingNumber: shipment.trackingNumber,
    error: shipment.status === "failed" ? shipment.error : null,
    createdAt: shipment.createdAt.toISOString(),
  }));
}
