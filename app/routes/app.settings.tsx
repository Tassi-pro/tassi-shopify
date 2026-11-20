import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { authenticate } from "../shopify.server";
import { TassiClient } from "../tassi/client.server";
import { productionAllowed, tassiBaseUrl, type TassiEnvironment } from "../tassi/config.server";
import { TassiApiError, TassiNetworkError } from "../tassi/errors";
import { getShopApiKey, getShopSettings, saveShopSettings } from "../tassi/settings.server";
import { ensureCarrierService } from "../tassi/carrier.server";
import { ensureTassiWebhook, resetTassiWebhook } from "app/tassi/tassi-webhook.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  return {
    settings: await getShopSettings(session.shop),
    productionAllowed: productionAllowed(),
  };
};

type ActionResult = { ok: true; warnings: string[] } | { ok: false; errors: string[] };

export const action = async ({ request }: ActionFunctionArgs): Promise<ActionResult> => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();

  const newApiKey = String(form.get("apiKey") ?? "").trim();
  const pickupPointId = Number(form.get("pickupPointId"));
  const environment: TassiEnvironment = form.get("environment") === "production" ? "production" : "sandbox";

  // 1. Vérifications locales, sans appel réseau
  const errors: string[] = [];
  const apiKey = newApiKey || (await getShopApiKey(shop)); // champ vide = garder la clé enregistrée
  if (!apiKey) errors.push("La clé API Tassi est obligatoire.");
  else if (!apiKey.startsWith("tassi_sec_"))
    errors.push("La clé API doit être une clé secrète, qui commence par tassi_sec_.");
  if (!Number.isInteger(pickupPointId) || pickupPointId <= 0)
    errors.push("L'identifiant du point de collecte doit être un nombre.");
  if (environment === "production" && !productionAllowed()) errors.push("La production n'est pas encore disponible.");
  if (errors.length > 0 || !apiKey) return { ok: false, errors };

  // 2. Vérification auprès de Tassi : la clé et le point de collecte
  const warnings: string[] = [];
  try {
    const tassi = new TassiClient({
      apiKey,
      baseUrl: tassiBaseUrl(environment),
    });
    const { pickup_point: point } = await tassi.getPickupPoint(pickupPointId);

    if (
      point.latitude === null ||
      point.latitude === undefined ||
      point.longitude === null ||
      point.longitude === undefined
    ) {
      warnings.push(
        "Ce point de collecte n'a pas de coordonnées GPS : Tassi devine sa position à partir de l'adresse, ce qui peut être faux. Renseignez-les dans votre tableau de bord Tassi.",
      );
    }
    if (point.serviceable === false) {
      warnings.push("Tassi indique que ce point de collecte n'est pas desservi pour le moment.");
    }
  } catch (error) {
    if (error instanceof TassiApiError && error.kind === "authentication") {
      return {
        ok: false,
        errors: ["Tassi refuse cette clé API. Vérifiez-la dans votre tableau de bord Tassi, page Clés API."],
      };
    }
    if (error instanceof TassiApiError && (error.kind === "not_found" || error.kind === "permission")) {
      return {
        ok: false,
        errors: [`Le point de collecte ${pickupPointId} n'existe pas sur ce compte Tassi.`],
      };
    }
    if (error instanceof TassiNetworkError) {
      return {
        ok: false,
        errors: ["Impossible de joindre Tassi pour vérifier les réglages. Réessayez dans quelques instants."],
      };
    }
    return {
      ok: false,
      errors: [error instanceof Error ? error.message : "Erreur inattendue."],
    };
  }

  // 3. Enregistrement (la clé n'est réécrite que si le marchand en a saisi une nouvelle)
  // 3. Enregistrement (la clé n'est réécrite que si le marchand en a saisi une nouvelle)
  const previous = await getShopSettings(shop);
  const accountChanged =
    (newApiKey !== "" && newApiKey !== (await getShopApiKey(shop))) || previous.environment !== environment;
  if (accountChanged) {
    await resetTassiWebhook(shop); // l'ancien endpoint appartient à l'autre compte Tassi
  }
  await saveShopSettings(shop, {
    ...(newApiKey ? { apiKey: newApiKey } : {}),
    pickupPointId,
    environment,
  });

  // 4. Activation des tarifs Tassi au paiement (et détection du forfait)
  const carrier = await ensureCarrierService(admin, shop);
  if (!carrier.ok) warnings.push(carrier.message);

  const webhookWarning = await ensureTassiWebhook(shop);
  if (webhookWarning) warnings.push(webhookWarning);

  return { ok: true, warnings };
};

// ─── Affichage ───────────────────────────────────────────────────────────────

export default function Settings() {
  const { settings, productionAllowed } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const saving = useNavigation().state === "submitting";

  return (
    <s-page heading="Réglages Tassi">
      {result && !result.ok && (
        <s-banner tone="critical" heading="Les réglages n'ont pas été enregistrés">
          {result.errors.map((e) => (
            <s-paragraph key={e}>{e}</s-paragraph>
          ))}
        </s-banner>
      )}
      {result?.ok && (
        <s-banner tone={result.warnings.length > 0 ? "warning" : "success"} heading="Réglages enregistrés">
          {result.warnings.map((w) => (
            <s-paragraph key={w}>{w}</s-paragraph>
          ))}
        </s-banner>
      )}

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

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
