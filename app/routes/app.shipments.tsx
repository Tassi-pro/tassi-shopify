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
import { bucketLabel, parseShipmentBucket, SHIPMENT_BUCKETS } from "../application/shipments/shipment-bucket";
import { localizedHref, localeFromRequest, t, type Locale } from "../i18n";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const filter = parseShipmentBucket(new URL(request.url).searchParams.get("filter"));

  const locale = localeFromRequest(request);

  return { locale, ...(await listShipments(session.shop, filter, locale)) };
};

export const action = async ({ request }: ActionFunctionArgs): Promise<RetryShipmentResult> => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();

  return retryShipment(admin, session.shop, Number(form.get("shipmentId")), localeFromRequest(request));
};

export default function Shipments() {
  const { locale, ...list } = useLoaderData<typeof loader>();
  const retryResult = useActionData<typeof action>();
  const toHandle = list.counts.needsAttention;

  return (
    <s-page heading={t(locale, "shipments.title")}>
      {retryResult && <s-banner tone={retryResult.ok ? "success" : "critical"} heading={retryResult.message} />}

      {toHandle > 0 && list.filter !== "needsAttention" && (
        <s-banner tone="critical" heading={t(locale, "shipments.attention.heading", { count: toHandle })}>
          <s-paragraph>{t(locale, "shipments.attention.body")}</s-paragraph>
          <s-button slot="secondary-actions" href={localizedHref("/app/shipments?filter=needsAttention", locale)}>
            {t(locale, "shipments.attention.cta")}
          </s-button>
        </s-banner>
      )}

      {list.total === 0 ? (
        <s-section>
          <s-paragraph>{t(locale, "shipments.empty")}</s-paragraph>
        </s-section>
      ) : (
        <s-section padding="none">
          <s-box padding="base">
            <Filters locale={locale} list={list} />
          </s-box>
          {list.shipments.length === 0 ? (
            <s-box padding="base">
              <s-text color="subdued">{t(locale, "shipments.empty_bucket")}</s-text>
            </s-box>
          ) : (
            <ShipmentsTable locale={locale} shipments={list.shipments} />
          )}
        </s-section>
      )}
    </s-page>
  );
}

function Filters({ locale, list }: { locale: Locale; list: ShipmentList }) {
  return (
    <s-stack direction="inline" gap="small">
      <FilterButton href={localizedHref("/app/shipments", locale)} active={list.filter === null}>
        {t(locale, "shipments.filter.all", { count: list.total })}
      </FilterButton>
      {SHIPMENT_BUCKETS.filter((bucket) => list.counts[bucket] > 0 || list.filter === bucket).map((bucket) => (
        <FilterButton
          key={bucket}
          href={localizedHref(`/app/shipments?filter=${bucket}`, locale)}
          active={list.filter === bucket}
        >
          {bucketLabel(bucket, locale)} ({list.counts[bucket]})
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

function ShipmentsTable({ locale, shipments }: { locale: Locale; shipments: ShipmentView[] }) {
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });

  return (
    <s-table>
      <s-table-header-row>
        <s-table-header>{t(locale, "shipments.col.order")}</s-table-header>
        <s-table-header>{t(locale, "shipments.col.date")}</s-table-header>
        <s-table-header>{t(locale, "shipments.col.status")}</s-table-header>
        <s-table-header>{t(locale, "shipments.col.tracking")}</s-table-header>
        <s-table-header>{t(locale, "shipments.col.label")}</s-table-header>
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
                {s.retryable && <RetryButton locale={locale} shipmentId={s.id} />}
              </s-stack>
            </s-table-cell>
            <s-table-cell>
              <TrackingCell number={s.trackingNumber} url={s.trackingUrl} />
            </s-table-cell>
            <s-table-cell>
              <LabelCell locale={locale} shipmentId={s.id} label={s.label} />
            </s-table-cell>
          </s-table-row>
        ))}
      </s-table-body>
    </s-table>
  );
}

function RetryButton({ locale, shipmentId }: { locale: Locale; shipmentId: number }) {
  const navigation = useNavigation();
  const retrying = navigation.state !== "idle" && navigation.formData?.get("shipmentId") === String(shipmentId);

  return (
    <Form method="post">
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <s-button type="submit" loading={retrying}>
        {t(locale, "shipments.retry")}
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

function LabelCell({ locale, shipmentId, label }: { locale: Locale; shipmentId: number; label: LabelAvailability }) {
  if (label === "printable")
    return (
      <s-link href={localizedHref(`/app/shipments/${shipmentId}/label`, locale)}>
        {t(locale, "shipments.label.print")}
      </s-link>
    );
  if (label === "waiting") return <s-text color="subdued">{t(locale, "shipments.label.waiting")}</s-text>;

  return "—";
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
