import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { getShopSettingsView } from "../application/shop-settings/shop-settings.server";
import {
  updateShopSettings,
  type SettingsForm,
  type UpdateSettingsResult,
} from "../application/shop-settings/update-shop-settings.server";
import { isProductionAllowed } from "../infrastructure/config/env.server";
import { localeFromRequest, t, type Locale } from "../i18n";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  return {
    locale: localeFromRequest(request),
    settings: await getShopSettingsView(session.shop),
    productionAllowed: isProductionAllowed(),
  };
};

export const action = async ({ request }: ActionFunctionArgs): Promise<UpdateSettingsResult> => {
  const { admin, session } = await authenticate.admin(request);

  return updateShopSettings(
    admin,
    session.shop,
    readSettingsForm(await request.formData()),
    localeFromRequest(request),
  );
};

function readSettingsForm(form: FormData): SettingsForm {
  return {
    apiKey: String(form.get("apiKey") ?? ""),
    pickupPointId: Number(form.get("pickupPointId")),
    environment: form.get("environment") === "production" ? "production" : "sandbox",
    fallbackRate: String(form.get("fallbackRate") ?? ""),
  };
}

// ─── View ───────────────────────────────────────────────────────────────────

export default function Settings() {
  const { locale, settings, productionAllowed } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const saving = useNavigation().state === "submitting";

  return (
    <s-page heading={t(locale, "settings.title")}>
      {result && <ResultBanner locale={locale} result={result} />}

      <Form method="post">
        <s-stack gap="base">
          <s-section heading={t(locale, "settings.account.heading")}>
            <s-stack gap="base">
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-text>{t(locale, "settings.account.current_env")}</s-text>
                <EnvironmentBadge locale={locale} environment={settings.environment} />
              </s-stack>
              <s-password-field
                name="apiKey"
                label={t(locale, "settings.api_key.label")}
                placeholder={settings.apiKeyMasked ?? "tassi_sec_…"}
                details={
                  settings.apiKeyMasked
                    ? t(locale, "settings.api_key.saved", { key: settings.apiKeyMasked })
                    : t(locale, "settings.api_key.help")
                }
                autocomplete="off"
              />
              <s-select name="environment" label={t(locale, "settings.env.label")} value={settings.environment}>
                <s-option value="sandbox">{t(locale, "settings.env.sandbox")}</s-option>
                <s-option value="production" disabled={!productionAllowed}>
                  {t(locale, productionAllowed ? "settings.env.production" : "settings.env.production_soon")}
                </s-option>
              </s-select>
            </s-stack>
          </s-section>

          <s-section heading={t(locale, "settings.pickup.heading")}>
            <s-number-field
              name="pickupPointId"
              label={t(locale, "settings.pickup.label")}
              value={settings.pickupPointId ? String(settings.pickupPointId) : ""}
              min={1}
              step={1}
              details={t(locale, "settings.pickup.help")}
            />
          </s-section>

          <s-section heading={t(locale, "settings.fallback.heading")}>
            <s-text-field
              name="fallbackRate"
              label={t(locale, "settings.fallback.label")}
              value={settings.fallbackRate ?? ""}
              suffix="€"
              placeholder={t(locale, "settings.fallback.placeholder")}
              details={t(locale, "settings.fallback.help")}
            />
          </s-section>

          <PhoneRequiredSection locale={locale} />

          <s-section heading={t(locale, "settings.connections.heading")}>
            <s-stack gap="base">
              <ConnectionStatus
                label={t(locale, "settings.connections.rates")}
                active={Boolean(settings.carrierServiceId)}
                activeText={t(locale, "settings.connections.rates_on")}
                inactiveText={t(locale, "settings.connections.rates_off")}
              />
              <ConnectionStatus
                label={t(locale, "settings.connections.tracking")}
                active={settings.trackingActive}
                activeText={t(locale, "settings.connections.tracking_on")}
                inactiveText={t(locale, "settings.connections.tracking_off")}
              />
            </s-stack>
          </s-section>

          <s-stack direction="inline" justifyContent="end">
            <s-button type="submit" variant="primary" loading={saving}>
              {t(locale, "settings.save")}
            </s-button>
          </s-stack>
        </s-stack>
      </Form>
    </s-page>
  );
}

/** Shopify gives no API to read this checkout setting: the merchant is told how to check it. */
function PhoneRequiredSection({ locale }: { locale: Locale }) {
  return (
    <s-section heading={t(locale, "settings.phone.heading")}>
      <s-stack gap="base">
        <s-banner tone="warning" heading={t(locale, "settings.phone.banner")}>
          <s-paragraph>{t(locale, "settings.phone.banner_body")}</s-paragraph>
        </s-banner>
        <s-ordered-list>
          <s-list-item>{t(locale, "settings.phone.step1")}</s-list-item>
          <s-list-item>{t(locale, "settings.phone.step2")}</s-list-item>
          <s-list-item>{t(locale, "settings.phone.step3")}</s-list-item>
        </s-ordered-list>
        <s-box>
          <s-button href="shopify://admin/settings/checkout" target="_blank">
            {t(locale, "settings.phone.cta")}
          </s-button>
        </s-box>
      </s-stack>
    </s-section>
  );
}

function EnvironmentBadge({ locale, environment }: { locale: Locale; environment: string }) {
  return environment === "production" ? (
    <s-badge tone="success">{t(locale, "settings.env.production")}</s-badge>
  ) : (
    <s-badge tone="warning">{t(locale, "settings.env.badge_sandbox")}</s-badge>
  );
}

function ConnectionStatus(props: { label: string; active: boolean; activeText: string; inactiveText: string }) {
  return (
    <s-stack direction="inline" gap="small" alignItems="start">
      <s-icon
        type={props.active ? "check-circle-filled" : "circle-dashed"}
        tone={props.active ? "success" : "neutral"}
      />
      <s-stack gap="none">
        <s-text type="strong">{props.label}</s-text>
        <s-text color="subdued">{props.active ? props.activeText : props.inactiveText}</s-text>
      </s-stack>
    </s-stack>
  );
}

function ResultBanner({ locale, result }: { locale: Locale; result: UpdateSettingsResult }) {
  if (!result.ok) {
    return (
      <s-banner tone="critical" heading={t(locale, "settings.result.error")}>
        <Paragraphs lines={result.errors} />
      </s-banner>
    );
  }

  return (
    <s-banner tone={result.warnings.length > 0 ? "warning" : "success"} heading={t(locale, "settings.result.saved")}>
      <Paragraphs lines={result.warnings} />
    </s-banner>
  );
}

function Paragraphs({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((line) => (
        <s-paragraph key={line}>{line}</s-paragraph>
      ))}
    </>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
