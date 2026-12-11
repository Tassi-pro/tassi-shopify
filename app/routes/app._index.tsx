import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  getHomeDashboard,
  type HomeDashboard,
  type SetupStep,
  type WalletView,
} from "../application/home/get-home-dashboard.server";
import { bucketLabel, type ShipmentSummary } from "../application/shipments/shipment-bucket";
import { findShopSettings } from "../infrastructure/persistence/shop-settings.repository.server";
import { syncShopIntegrations } from "../application/shop-settings/sync-shop-integrations.server";
import { localizedHref, localeFromRequest, t, type Locale } from "../i18n";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  // First, so the setup checklist reflects the URLs it may just have registered.
  const settings = await syncShopIntegrations(admin, session.shop, await findShopSettings(session.shop));
  const locale = localeFromRequest(request);

  return { locale, dashboard: await getHomeDashboard(session.shop, settings, locale) };
};

export default function Index() {
  const { locale, dashboard } = useLoaderData<typeof loader>();
  const setupDone = dashboard.setup.every((step) => step.done);

  return (
    <s-page heading={t(locale, "home.title")}>
      {!dashboard.configured && (
        <s-banner tone="info" heading={t(locale, "home.welcome.heading")}>
          <s-paragraph>{t(locale, "home.welcome.body")}</s-paragraph>
          <s-button slot="secondary-actions" href={localizedHref("/app/settings", locale)}>
            {t(locale, "home.welcome.cta")}
          </s-button>
        </s-banner>
      )}

      {!setupDone && <SetupChecklist locale={locale} steps={dashboard.setup} />}

      <ShipmentsOverview locale={locale} shipments={dashboard.shipments} />

      {dashboard.configured && <WalletSection locale={locale} wallet={dashboard.wallet} />}

      {setupDone && <SetupChecklist locale={locale} steps={dashboard.setup} />}
    </s-page>
  );
}

function SetupChecklist({ locale, steps }: { locale: Locale; steps: SetupStep[] }) {
  const done = steps.filter((step) => step.done).length;

  return (
    <s-section heading={t(locale, "home.setup.heading", { done, total: steps.length })}>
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
            <s-button href={localizedHref("/app/settings", locale)}>{t(locale, "home.setup.open_settings")}</s-button>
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

function ShipmentsOverview({ locale, shipments }: { locale: Locale; shipments: HomeDashboard["shipments"] }) {
  return (
    <s-section heading={t(locale, "home.shipments.heading")}>
      <s-stack gap="base">
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(140px, 1fr))" gap="base">
          {SHIPMENT_TILES.map(({ bucket, tone }) => (
            <s-clickable
              key={bucket}
              href={localizedHref(`/app/shipments?filter=${bucket}`, locale)}
              padding="base"
              border="base"
              borderRadius="base"
            >
              <s-stack gap="small-200">
                <s-text color="subdued">{bucketLabel(bucket, locale)}</s-text>
                <s-heading>
                  <s-text tone={shipments[bucket] > 0 ? tone : "neutral"}>{shipments[bucket]}</s-text>
                </s-heading>
              </s-stack>
            </s-clickable>
          ))}
        </s-grid>
        <s-link href={localizedHref("/app/shipments", locale)}>{t(locale, "home.shipments.view_all")}</s-link>
      </s-stack>
    </s-section>
  );
}

function WalletSection({ locale, wallet }: { locale: Locale; wallet: WalletView | null }) {
  if (!wallet) {
    return (
      <s-section heading={t(locale, "home.wallet.heading")}>
        <s-text color="subdued">{t(locale, "home.wallet.unavailable")}</s-text>
      </s-section>
    );
  }

  return (
    <s-section heading={t(locale, "home.wallet.heading")}>
      <s-stack gap="small-200">
        <s-heading>
          {t(locale, "home.wallet.available", { amount: formatMoney(locale, wallet.available, wallet.currency) })}
        </s-heading>
        <s-text color="subdued">
          {t(locale, "home.wallet.held", { amount: formatMoney(locale, wallet.held, wallet.currency) })}
        </s-text>
      </s-stack>
    </s-section>
  );
}

function formatMoney(locale: Locale, amount: string, currency: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(Number(amount));
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
