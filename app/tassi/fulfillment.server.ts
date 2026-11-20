/**
 * Met à jour la commande Shopify quand le colis Tassi avance :
 * création de la livraison (« Expédiée ») puis événements de suivi.
 */
import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import { isShipped, shopifyEventStatus, trackingUrl } from "./fulfillment-status";

type ShipmentRow = {
  id: number;
  shopifyOrderId: string;
  orderName: string;
  trackingNumber: string | null;
  shopifyFulfillmentId: string | null;
};

type GraphqlClient = Awaited<ReturnType<typeof unauthenticated.admin>>["admin"]["graphql"];

async function graphql<T>(gql: GraphqlClient, query: string, variables: Record<string, unknown>): Promise<T> {
  const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "requête";

  let response: Response;
  try {
    response = await gql(query, { variables });
  } catch (error) {
    // La librairie Shopify lance une Response (et non une Error) quand l'appel échoue.
    if (error instanceof Response) {
      const body = await error.text().catch(() => "");
      throw new Error(`${operation} : Shopify a répondu ${error.status} ${body}`);
    }
    // Erreurs GraphQL (champ inconnu, accès refusé…) : le détail est dans error.body.
    const detail = (error as { body?: unknown }).body;
    throw new Error(
      `${operation} : ${error instanceof Error ? error.message : String(error)} ${detail ? JSON.stringify(detail) : ""}`,
    );
  }

  const json = (await response.json()) as { data?: T; errors?: unknown };
  if (json.errors || !json.data) throw new Error(`${operation} : erreur GraphQL ${JSON.stringify(json.errors)}`);

  return json.data;
}

function throwUserErrors(operation: string, errors: Array<{ message: string }> | undefined): void {
  if (errors && errors.length > 0) {
    throw new Error(`${operation} refusé par Shopify : ${errors.map((e) => e.message).join(" ; ")}`);
  }
}

/** Crée la livraison Shopify avec le numéro de suivi Tassi. Renvoie son id, ou null si rien à expédier. */
async function createFulfillment(gql: GraphqlClient, shipment: ShipmentRow): Promise<string | null> {
  const { order } = await graphql<{
    order: { fulfillmentOrders: { nodes: Array<{ id: string; status: string }> } } | null;
  }>(
    gql,
    `
      #graphql
      query TassiFulfillmentOrders($id: ID!) {
        order(id: $id) {
          fulfillmentOrders(first: 10) {
            nodes {
              id
              status
            }
          }
        }
      }
    `,
    { id: `gid://shopify/Order/${shipment.shopifyOrderId}` },
  );

  // Seules les parties encore à expédier ; si le marchand a déjà tout expédié à la main, on ne touche à rien.
  const open = (order?.fulfillmentOrders.nodes ?? []).filter((fo) => ["OPEN", "IN_PROGRESS"].includes(fo.status));
  if (open.length === 0) return null;

  const number = shipment.trackingNumber ?? undefined;
  const { fulfillmentCreate } = await graphql<{
    fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: Array<{ message: string }> };
  }>(
    gql,
    `
      #graphql
      mutation TassiFulfillmentCreate($fulfillment: FulfillmentInput!) {
        fulfillmentCreate(fulfillment: $fulfillment) {
          fulfillment {
            id
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
    {
      fulfillment: {
        lineItemsByFulfillmentOrder: open.map((fo) => ({ fulfillmentOrderId: fo.id })),
        notifyCustomer: true,
        trackingInfo: {
          company: "Tassi",
          ...(number ? { number, url: trackingUrl(number, process.env.TASSI_TRACKING_URL) } : {}),
        },
      },
    },
  );
  throwUserErrors("La création de la livraison", fulfillmentCreate.userErrors);

  return fulfillmentCreate.fulfillment?.id ?? null;
}

/** Ajoute un événement de suivi (« En transit », « Livrée »…) sur la livraison Shopify. */
async function createFulfillmentEvent(
  gql: GraphqlClient,
  fulfillmentId: string,
  status: string,
  happenedAt: Date,
): Promise<void> {
  const { fulfillmentEventCreate } = await graphql<{
    fulfillmentEventCreate: { userErrors: Array<{ message: string }> };
  }>(
    gql,
    `
      #graphql
      mutation TassiFulfillmentEvent($event: FulfillmentEventInput!) {
        fulfillmentEventCreate(fulfillmentEvent: $event) {
          fulfillmentEvent {
            id
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
    { event: { fulfillmentId, status, happenedAt: happenedAt.toISOString() } },
  );
  throwUserErrors("L'événement de suivi", fulfillmentEventCreate.userErrors);
}

/**
 * À appeler après chaque nouveau statut Tassi.
 * Lance une erreur si Shopify échoue : le webhook répondra 500 et Tassi renverra l'événement.
 */
export async function syncShopifyFulfillment(
  shop: string,
  shipment: ShipmentRow,
  tassiStatus: string,
  happenedAt: Date,
): Promise<void> {
  if (!isShipped(tassiStatus) && !shipment.shopifyFulfillmentId) return; // pas encore parti

  const { admin } = await unauthenticated.admin(shop);
  let fulfillmentId = shipment.shopifyFulfillmentId;

  // 1. Première fois que le colis part : la commande passe « Expédiée ».
  if (!fulfillmentId) {
    fulfillmentId = await createFulfillment(admin.graphql, shipment);
    if (!fulfillmentId) {
      console.info(`[fulfillment] ${shop} : ${shipment.orderName} déjà expédiée dans Shopify, rien à faire`);
      return;
    }
    await prisma.tassiShipment.update({ where: { id: shipment.id }, data: { shopifyFulfillmentId: fulfillmentId } });
    console.info(`[fulfillment] ${shop} : ${shipment.orderName} marquée expédiée (${fulfillmentId})`);
  }

  // 2. Événement de suivi pour le client.
  const eventStatus = shopifyEventStatus(tassiStatus);
  if (eventStatus) {
    await createFulfillmentEvent(admin.graphql, fulfillmentId, eventStatus, happenedAt);
    console.info(`[fulfillment] ${shop} : ${shipment.orderName} → suivi ${eventStatus}`);
  }
}
