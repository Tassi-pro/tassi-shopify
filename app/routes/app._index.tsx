import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getShopSettings } from "app/tassi/settings.server";
import { ensureCarrierService } from "app/tassi/carrier.server";
import { ensureTassiWebhook } from "app/tassi/tassi-webhook.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  // Si la boutique est configurée, on s'assure que Shopify a la bonne adresse de rappel.
  const settings = await getShopSettings(session.shop);
  if (settings.configured) {
    try {
      await ensureCarrierService(admin, session.shop);
      await ensureTassiWebhook(session.shop);
    } catch (error) {
      // Un échec ici ne doit pas empêcher d'afficher l'app : on réessaiera à la prochaine ouverture.
      console.warn(`[carrier-service] mise à jour de l'adresse impossible pour ${session.shop} :`, error);
    }
  }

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
