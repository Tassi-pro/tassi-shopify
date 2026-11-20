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
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  return {
    settings: await getShopSettingsView(session.shop),
    productionAllowed: isProductionAllowed(),
  };
};

export const action = async ({ request }: ActionFunctionArgs): Promise<UpdateSettingsResult> => {
  const { admin, session } = await authenticate.admin(request);

  return updateShopSettings(admin, session.shop, readSettingsForm(await request.formData()));
};

function readSettingsForm(form: FormData): SettingsForm {
  return {
    apiKey: String(form.get("apiKey") ?? ""),
    pickupPointId: Number(form.get("pickupPointId")),
    environment: form.get("environment") === "production" ? "production" : "sandbox",
  };
}

// ─── View ───────────────────────────────────────────────────────────────────

export default function Settings() {
  const { settings, productionAllowed } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const saving = useNavigation().state === "submitting";

  return (
    <s-page heading="Réglages Tassi">
      {result && <ResultBanner result={result} />}

      <Form method="post">
        <s-section heading="Compte Tassi">
          <s-text-field
            name="apiKey"
            label="Clé API secrète"
            placeholder={settings.apiKeyMasked ?? "tassi_sec_…"}
            details={
              settings.apiKeyMasked
                ? `Clé enregistrée : ${settings.apiKeyMasked}. Laissez vide pour la garder.`
                : "Votre clé secrète, dans le tableau de bord Tassi, page Clés API."
            }
            autocomplete="off"
          />
          <s-select name="environment" label="Environnement" value={settings.environment}>
            <s-option value="sandbox">Sandbox (tests, paiements fictifs)</s-option>
            <s-option value="production" disabled={!productionAllowed}>
              {productionAllowed ? "Production" : "Production (bientôt disponible)"}
            </s-option>
          </s-select>
        </s-section>

        <s-section heading="Point de collecte">
          <s-text-field
            name="pickupPointId"
            label="Identifiant du point de collecte"
            value={settings.pickupPointId ? String(settings.pickupPointId) : ""}
            details="Le lieu où les transporteurs récupèrent vos colis. Créez-le dans votre tableau de bord Tassi, avec ses coordonnées GPS."
          />
        </s-section>

        <s-section heading="Frais de port au paiement">
          <s-paragraph>
            {settings.carrierServiceId
              ? "✅ Les tarifs Tassi sont proposés à vos clients au moment du paiement."
              : "Pas encore actifs. Ils s'activent à l'enregistrement de vos réglages, si votre forfait Shopify le permet."}
          </s-paragraph>
        </s-section>

        <s-button type="submit" variant="primary" loading={saving}>
          Enregistrer
        </s-button>
      </Form>
    </s-page>
  );
}

function ResultBanner({ result }: { result: UpdateSettingsResult }) {
  if (!result.ok) {
    return (
      <s-banner tone="critical" heading="Les réglages n'ont pas été enregistrés">
        <Paragraphs lines={result.errors} />
      </s-banner>
    );
  }

  return (
    <s-banner tone={result.warnings.length > 0 ? "warning" : "success"} heading="Réglages enregistrés">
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
