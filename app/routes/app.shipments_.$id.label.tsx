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
import { authenticate } from "../shopify.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  const label = await getShippingLabel(session.shop, Number(params.id));
  if (label.status === "not_found") throw new Response("Expédition introuvable", { status: 404 });

  return { label };
};

export default function ShippingLabelPage() {
  const { label } = useLoaderData<typeof loader>();
  const heading = "orderName" in label ? `Étiquette de la commande ${label.orderName}` : "Étiquette";

  return (
    <s-page heading={heading}>
      <s-section>
        <s-stack gap="base">
          <LabelContent label={label} />
          <s-link href="/app/shipments">Retour aux expéditions</s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}

function LabelContent({ label }: { label: ShippingLabelResult }) {
  switch (label.status) {
    case "ready":
      return (
        <s-stack gap="base">
          <s-paragraph>
            Imprimez l&apos;étiquette et collez-la sur le colis avant le passage du transporteur.
          </s-paragraph>
          <s-button variant="primary" href={label.downloadUrl} target="_blank">
            Ouvrir l&apos;étiquette (PDF)
          </s-button>
        </s-stack>
      );
    case "not_ready":
      return (
        <s-banner tone="info" heading="Étiquette pas encore prête">
          <s-paragraph>
            Tassi crée l&apos;étiquette dès qu&apos;un transporteur accepte l&apos;expédition. Revenez sur cette page
            dans quelques minutes.
          </s-paragraph>
        </s-banner>
      );
    case "unavailable":
      return (
        <s-banner tone="warning" heading="Pas d'étiquette pour cette expédition">
          <s-paragraph>{label.reason}</s-paragraph>
        </s-banner>
      );
    case "unreachable":
      return (
        <s-banner tone="critical" heading="Tassi est injoignable">
          <s-paragraph>
            Impossible de récupérer l&apos;étiquette pour le moment. Réessayez dans quelques instants.
          </s-paragraph>
        </s-banner>
      );
    default:
      return null;
  }
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
