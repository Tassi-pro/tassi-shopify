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
    fallbackRate: String(form.get("fallbackRate") ?? ""),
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
        <s-stack gap="base">
          <s-section heading="Compte Tassi">
            <s-stack gap="base">
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-text>Environnement actuel :</s-text>
                <EnvironmentBadge environment={settings.environment} />
              </s-stack>
              <s-password-field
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
            </s-stack>
          </s-section>

          <s-section heading="Point de collecte">
            <s-number-field
              name="pickupPointId"
              label="Identifiant du point de collecte"
              value={settings.pickupPointId ? String(settings.pickupPointId) : ""}
              min={1}
              step={1}
              details="Le lieu où les transporteurs récupèrent vos colis. Créez-le dans votre tableau de bord Tassi, avec ses coordonnées GPS."
            />
          </s-section>

          <s-section heading="Frais de port de secours">
            <s-text-field
              name="fallbackRate"
              label="Montant affiché si Tassi ne répond pas à temps"
              value={settings.fallbackRate ?? ""}
              suffix="€"
              placeholder="Par exemple 5,50"
              details="Si Tassi est lent ou indisponible au moment du paiement, vos clients voient « Livraison Tassi » à ce prix au lieu de ne pas voir Tassi. La commande est ensuite expédiée en Tassi Standard, au prix réel de Tassi. Laissez vide pour ne rien afficher."
            />
          </s-section>

          <PhoneRequiredSection />

          <s-section heading="Connexions">
            <s-stack gap="base">
              <ConnectionStatus
                label="Tarifs Tassi au paiement"
                active={Boolean(settings.carrierServiceId)}
                activeText="Vos clients voient les tarifs Tassi au moment du paiement."
                inactiveText="S'activent à l'enregistrement des réglages, si votre forfait Shopify le permet."
              />
              <ConnectionStatus
                label="Suivi automatique des colis"
                active={settings.trackingActive}
                activeText="Tassi informe l'app de chaque étape : les commandes passent « Expédiée » et vos clients suivent leur colis."
                inactiveText="S'active à l'enregistrement des réglages."
              />
            </s-stack>
          </s-section>

          <s-stack direction="inline" justifyContent="end">
            <s-button type="submit" variant="primary" loading={saving}>
              Enregistrer
            </s-button>
          </s-stack>
        </s-stack>
      </Form>
    </s-page>
  );
}

/** Shopify gives no API to read this checkout setting: the merchant is told how to check it. */
function PhoneRequiredSection() {
  return (
    <s-section heading="Téléphone du client">
      <s-stack gap="base">
        <s-banner tone="warning" heading="Rendez le téléphone obligatoire au paiement">
          <s-paragraph>
            Le transporteur appelle le client pour la livraison : sans numéro de téléphone, Tassi refuse
            l&apos;expédition.
          </s-paragraph>
        </s-banner>
        <s-ordered-list>
          <s-list-item>Ouvrez Paramètres, puis Checkout.</s-list-item>
          <s-list-item>
            Dans les champs du formulaire client, trouvez le numéro de téléphone de l&apos;adresse de livraison.
          </s-list-item>
          <s-list-item>Choisissez « Obligatoire », puis enregistrez.</s-list-item>
        </s-ordered-list>
        <s-box>
          <s-button href="shopify://admin/settings/checkout" target="_blank">
            Ouvrir les réglages du checkout
          </s-button>
        </s-box>
      </s-stack>
    </s-section>
  );
}

function EnvironmentBadge({ environment }: { environment: string }) {
  return environment === "production" ? (
    <s-badge tone="success">Production</s-badge>
  ) : (
    <s-badge tone="warning">Sandbox : paiements fictifs</s-badge>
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
