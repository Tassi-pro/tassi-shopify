import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { syncCarrierService } from "../application/carrier-service/ensure-carrier-service.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  // For a configured shop, makes sure Shopify still has the right callback URL.
  await syncCarrierService(admin, session.shop);

  return null;
};

export default function Index() {
  return (
    <s-page heading="Tassi Livraison">
      <s-section heading="Bienvenue">
        <s-paragraph>
          Cette application calcule vos frais de port avec Tassi au moment du paiement, crée les expéditions de vos
          commandes et suit leur livraison.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
