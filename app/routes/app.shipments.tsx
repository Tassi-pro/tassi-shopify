import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { listShipments } from "../application/shipments/list-shipments.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  return { shipments: await listShipments(session.shop) };
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });

export default function Shipments() {
  const { shipments } = useLoaderData<typeof loader>();
  const failures = shipments.filter((s) => s.error).length;

  return (
    <s-page heading="Expéditions Tassi">
      {failures > 0 && (
        <s-banner tone="critical" heading={`${failures} commande(s) non expédiée(s)`}>
          <s-paragraph>
            Tassi n&apos;a pas pu créer ces expéditions. La raison est indiquée sous chaque commande : corrigez-la dans
            Shopify, puis créez l&apos;expédition depuis votre tableau de bord Tassi.
          </s-paragraph>
        </s-banner>
      )}

      <s-section padding="none">
        {shipments.length === 0 ? (
          <s-box padding="base">
            <s-paragraph>
              Aucune expédition pour le moment. Elles apparaîtront ici dès qu&apos;un client paiera une commande avec un
              mode de livraison Tassi.
            </s-paragraph>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Commande</s-table-header>
              <s-table-header>Date</s-table-header>
              <s-table-header>Livraison</s-table-header>
              <s-table-header>Statut</s-table-header>
              <s-table-header>Suivi</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {shipments.map((s) => (
                <s-table-row key={s.id}>
                  <s-table-cell>
                    {/* shopify:// makes App Bridge open the order in the Shopify admin */}
                    <s-link href={`shopify://admin/orders/${s.shopifyOrderId}`}>{s.orderName}</s-link>
                  </s-table-cell>
                  <s-table-cell>{dateFormat.format(new Date(s.createdAt))}</s-table-cell>
                  <s-table-cell>{s.option}</s-table-cell>
                  <s-table-cell>
                    <s-stack gap="small-200">
                      <s-badge tone={s.badge.tone}>{s.badge.label}</s-badge>
                      {s.error && <s-text tone="critical">{s.error}</s-text>}
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>{s.trackingNumber ?? "—"}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
