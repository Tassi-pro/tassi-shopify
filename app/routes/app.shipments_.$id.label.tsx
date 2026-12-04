/**
 * Shipping label of one shipment.
 *
 * The PDF opens in a new tab: Tassi's link needs no API key, and the embedded admin
 * frame cannot show it. The link is fetched again each time, as it expires after 2 h.
 */
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { getShippingLabel, type ShippingLabelResult } from "../application/shipments/get-shipping-label.server";
import { localizedHref, localeFromRequest, t, type Locale } from "../i18n";
import { authenticate } from "../shopify.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  const locale = localeFromRequest(request);

  const label = await getShippingLabel(session.shop, Number(params.id), locale);
  if (label.status === "not_found") throw new Response(t(locale, "label.not_found"), { status: 404 });

  return { locale, label };
};

export default function ShippingLabelPage() {
  const { locale, label } = useLoaderData<typeof loader>();
  const heading =
    "orderName" in label ? t(locale, "label.title_order", { order: label.orderName }) : t(locale, "label.title");

  return (
    <s-page heading={heading}>
      <s-section>
        <s-stack gap="base">
          <LabelContent locale={locale} label={label} />
          <s-link href={localizedHref("/app/shipments", locale)}>{t(locale, "label.back")}</s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}

function LabelContent({ locale, label }: { locale: Locale; label: ShippingLabelResult }) {
  switch (label.status) {
    case "ready":
      return (
        <s-stack gap="base">
          <s-paragraph>{t(locale, "label.ready.body")}</s-paragraph>
          <s-button variant="primary" href={label.downloadUrl} target="_blank">
            {t(locale, "label.ready.cta")}
          </s-button>
        </s-stack>
      );
    case "not_ready":
      return (
        <s-banner tone="info" heading={t(locale, "label.not_ready.heading")}>
          <s-paragraph>{t(locale, "label.not_ready.body")}</s-paragraph>
        </s-banner>
      );
    case "unavailable":
      return (
        <s-banner tone="warning" heading={t(locale, "label.unavailable.heading")}>
          <s-paragraph>{label.reason}</s-paragraph>
        </s-banner>
      );
    case "unreachable":
      return (
        <s-banner tone="critical" heading={t(locale, "label.unreachable.heading")}>
          <s-paragraph>{t(locale, "label.unreachable.body")}</s-paragraph>
        </s-banner>
      );
    default:
      return null;
  }
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
