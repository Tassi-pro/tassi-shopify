import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  getHomeDashboard,
  type HomeDashboard,
  type SetupStep,
  type WalletView,
} from "../application/home/get-home-dashboard.server";
import { BUCKET_LABELS, type ShipmentSummary } from "../application/shipments/shipment-bucket";
import { syncShopIntegrations } from "../application/shop-settings/sync-shop-integrations.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  // First, so the setup checklist reflects the URLs it may just have registered.
  await syncShopIntegrations(admin, session.shop);

  return { dashboard: await getHomeDashboard(session.shop) };
};

export default function Index() {
  const { dashboard } = useLoaderData<typeof loader>();
  const setupDone = dashboard.setup.every((step) => step.done);

  return (
    <s-page heading="Tassi Livraison">
      {!dashboard.configured && (
        <s-banner tone="info" heading="Bienvenue sur Tassi Livraison">
          <s-paragraph>
            Renseignez votre clé API Tassi et votre point de collecte pour proposer les tarifs Tassi à vos clients et
            expédier automatiquement leurs commandes.
          </s-paragraph>
          <s-button slot="secondary-actions" href="/app/settings">
            Configurer Tassi
          </s-button>
        </s-banner>
      )}

      {!setupDone && <SetupChecklist steps={dashboard.setup} />}

      <ShipmentsOverview shipments={dashboard.shipments} />

      {dashboard.configured && <WalletSection wallet={dashboard.wallet} />}

      {setupDone && <SetupChecklist steps={dashboard.setup} />}
    </s-page>
  );
}

function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((step) => step.done).length;

  return (
    <s-section heading={`Mise en route · ${done}/${steps.length}`}>
      <s-stack gap="base">
        {steps.map((step) => (
          <s-stack key={step.label} direction="inline" gap="small" alignItems="center">
            <s-icon
              type={step.done ? "check-circle-filled" : "circle-dashed"}
              tone={step.done ? "success" : "neutral"}
            />
            <s-stack gap="none">
              <s-text type={step.done ? "generic" : "strong"}>{step.label}</s-text>
              {!step.done && <s-text color="subdued">{step.hint}</s-text>}
            </s-stack>
          </s-stack>
        ))}
        {done < steps.length && (
          <s-box>
            <s-button href="/app/settings">Ouvrir les réglages</s-button>
          </s-box>
        )}
      </s-stack>
    </s-section>
  );
}

const SHIPMENT_TILES: Array<{ bucket: keyof ShipmentSummary; tone: "critical" | "neutral" }> = [
  { bucket: "preparing", tone: "neutral" },
  { bucket: "inTransit", tone: "neutral" },
  { bucket: "delivered", tone: "neutral" },
  { bucket: "needsAttention", tone: "critical" },
];

function ShipmentsOverview({ shipments }: { shipments: HomeDashboard["shipments"] }) {
  return (
    <s-section heading="Expéditions">
      <s-stack gap="base">
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="base">
          {SHIPMENT_TILES.map(({ bucket, tone }) => (
            <s-clickable
              key={bucket}
              href={`/app/shipments?filter=${bucket}`}
              padding="base"
              border="base"
              borderRadius="base"
            >
              <s-stack gap="small-200">
                <s-text color="subdued">{BUCKET_LABELS[bucket]}</s-text>
                <s-heading>
                  <s-text tone={shipments[bucket] > 0 ? tone : "neutral"}>{shipments[bucket]}</s-text>
                </s-heading>
              </s-stack>
            </s-clickable>
          ))}
        </s-grid>
        <s-link href="/app/shipments">Voir toutes les expéditions</s-link>
      </s-stack>
    </s-section>
  );
}

function WalletSection({ wallet }: { wallet: WalletView | null }) {
  if (!wallet) {
    return (
      <s-section heading="Wallet Tassi">
        <s-text color="subdued">Solde indisponible pour le moment : Tassi n&apos;a pas répondu.</s-text>
      </s-section>
    );
  }

  return (
    <s-section heading="Wallet Tassi">
      <s-stack gap="small-200">
        <s-heading>{formatMoney(wallet.available, wallet.currency)} disponibles</s-heading>
        <s-text color="subdued">
          {formatMoney(wallet.held, wallet.currency)} bloqués pour des expéditions en cours. Rechargez votre wallet
          depuis votre tableau de bord Tassi.
        </s-text>
      </s-stack>
    </s-section>
  );
}

function formatMoney(amount: string, currency: string): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(Number(amount));
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
