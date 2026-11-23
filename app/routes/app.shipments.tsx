import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { retryShipment, type RetryShipmentResult } from "../application/orders/retry-shipment.server";
import {
  listShipments,
  type LabelAvailability,
  type ShipmentList,
  type ShipmentView,
} from "../application/shipments/list-shipments.server";
import { BUCKET_LABELS, parseShipmentBucket, SHIPMENT_BUCKETS } from "../application/shipments/shipment-bucket";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const filter = parseShipmentBucket(new URL(request.url).searchParams.get("filter"));

  return listShipments(session.shop, filter);
};

export const action = async ({ request }: ActionFunctionArgs): Promise<RetryShipmentResult> => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();

  return retryShipment(admin, session.shop, Number(form.get("shipmentId")));
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });

export default function Shipments() {
  const list = useLoaderData<typeof loader>();
  const retryResult = useActionData<typeof action>();
  const toHandle = list.counts.needsAttention;

  return (
    <s-page heading="Expéditions Tassi">
      {retryResult && <s-banner tone={retryResult.ok ? "success" : "critical"} heading={retryResult.message} />}

      {toHandle > 0 && list.filter !== "needsAttention" && (
        <s-banner tone="critical" heading={`${toHandle} expédition(s) à traiter`}>
          <s-paragraph>
            Tassi a refusé ces expéditions, ou le transporteur signale un problème. La raison est indiquée sous chaque
            commande : corrigez la commande dans Shopify, puis cliquez sur « Réessayer ».
          </s-paragraph>
          <s-button slot="secondary-actions" href="/app/shipments?filter=needsAttention">
            Voir les expéditions à traiter
          </s-button>
        </s-banner>
      )}

      {list.total === 0 ? (
        <s-section>
          <s-paragraph>
            Aucune expédition pour le moment. Elles apparaîtront ici dès qu&apos;un client paiera une commande avec un
            mode de livraison Tassi.
          </s-paragraph>
        </s-section>
      ) : (
        <s-section padding="none">
          <s-box padding="base">
            <Filters list={list} />
          </s-box>
          {list.shipments.length === 0 ? (
            <s-box padding="base">
              <s-text color="subdued">Aucune expédition dans cette catégorie.</s-text>
            </s-box>
          ) : (
            <ShipmentsTable shipments={list.shipments} />
          )}
        </s-section>
      )}
    </s-page>
  );
}

function Filters({ list }: { list: ShipmentList }) {
  return (
    <s-stack direction="inline" gap="small">
      <FilterButton href="/app/shipments" active={list.filter === null}>
        Toutes ({list.total})
      </FilterButton>
      {SHIPMENT_BUCKETS.filter((bucket) => list.counts[bucket] > 0 || list.filter === bucket).map((bucket) => (
        <FilterButton key={bucket} href={`/app/shipments?filter=${bucket}`} active={list.filter === bucket}>
          {BUCKET_LABELS[bucket]} ({list.counts[bucket]})
        </FilterButton>
      ))}
    </s-stack>
  );
}

function FilterButton({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <s-button href={href} variant={active ? "primary" : "secondary"}>
      {children}
    </s-button>
  );
}

function ShipmentsTable({ shipments }: { shipments: ShipmentView[] }) {
  return (
    <s-table>
      <s-table-header-row>
        <s-table-header>Commande</s-table-header>
        <s-table-header>Date</s-table-header>
        <s-table-header>Statut</s-table-header>
        <s-table-header>Suivi</s-table-header>
        <s-table-header>Étiquette</s-table-header>
      </s-table-header-row>
      <s-table-body>
        {shipments.map((s) => (
          <s-table-row key={s.id}>
            <s-table-cell>
              <s-stack gap="none">
                {/* shopify:// makes App Bridge open the order in the Shopify admin */}
                <s-link href={`shopify://admin/orders/${s.shopifyOrderId}`}>{s.orderName}</s-link>
                <s-text color="subdued">{s.option}</s-text>
              </s-stack>
            </s-table-cell>
            <s-table-cell>{dateFormat.format(new Date(s.createdAt))}</s-table-cell>
            <s-table-cell>
              <s-stack gap="small-200">
                <s-badge tone={s.badge.tone}>{s.badge.label}</s-badge>
                {s.error && <s-text tone="critical">{s.error}</s-text>}
                {s.retryable && <RetryButton shipmentId={s.id} />}
              </s-stack>
            </s-table-cell>
            <s-table-cell>
              <TrackingCell number={s.trackingNumber} url={s.trackingUrl} />
            </s-table-cell>
            <s-table-cell>
              <LabelCell shipmentId={s.id} label={s.label} />
            </s-table-cell>
          </s-table-row>
        ))}
      </s-table-body>
    </s-table>
  );
}

function RetryButton({ shipmentId }: { shipmentId: number }) {
  const navigation = useNavigation();
  const retrying = navigation.state !== "idle" && navigation.formData?.get("shipmentId") === String(shipmentId);

  return (
    <Form method="post">
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <s-button type="submit" loading={retrying}>
        Réessayer
      </s-button>
    </Form>
  );
}

function TrackingCell({ number, url }: { number: string | null; url: string | null }) {
  if (!number) return "—";
  if (!url) return number;

  return (
    <s-link href={url} target="_blank">
      {number}
    </s-link>
  );
}

function LabelCell({ shipmentId, label }: { shipmentId: number; label: LabelAvailability }) {
  if (label === "printable") return <s-link href={`/app/shipments/${shipmentId}/label`}>Imprimer</s-link>;
  if (label === "waiting") return <s-text color="subdued">En attente du transporteur</s-text>;

  return "—";
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
