import type { ActionFunctionArgs } from "react-router";

import {
  shopifyRequestToTassi,
  tassiRatesToShopify,
  verifyShopifyHmac,
  type ShopifyRateRequest,
} from "../tassi/carrier-rates.server";
import {
  getCachedRates,
  ratesCacheKey,
  setCachedRates,
} from "../tassi/rates-cache.server";
import { tassiClientForShop } from "../tassi/settings.server";

/** Aucune option Tassi : le client voit les autres modes de livraison de la boutique. */
const noRates = () => Response.json({ rates: [] });

export const action = async ({ request }: ActionFunctionArgs) => {
  const rawBody = await request.text();

  // 1. L'appel vient-il bien de Shopify ?
  const signature = request.headers.get("X-Shopify-Hmac-Sha256");
  if (
    !verifyShopifyHmac(rawBody, signature, process.env.SHOPIFY_API_SECRET ?? "")
  ) {
    return new Response("Unauthorized", { status: 401 });
  }

  const shop = request.headers.get("X-Shopify-Shop-Domain");
  if (!shop) return noRates();
  console.info(`[carrier-service] ${shop} : demande de tarifs reçue`);

  // 2. À partir d'ici, on ne plante jamais : en cas de problème, liste vide.
  try {
    const body = JSON.parse(rawBody) as ShopifyRateRequest;

    // Au checkout : 4 s maximum et pas de nouvel essai, le client attend.
    const { client, pickupPointId, environment } = await tassiClientForShop(
      shop,
      { timeoutMs: 4000, maxRetries: 0 },
    );

    const mapped = shopifyRequestToTassi(body, pickupPointId);
    if ("skip" in mapped) {
      console.info(
        `[carrier-service] ${shop} : aucun tarif Tassi (${mapped.skip})`,
      );
      return noRates();
    }

    console.info(`[carrier-service] ${shop} : envoyé à Tassi :`, JSON.stringify(mapped.params));

    const key = ratesCacheKey(shop, environment, mapped.params);
    let tassiRates = getCachedRates(key);
    if (!tassiRates) {
      tassiRates = await client.getRates(mapped.params);
      setCachedRates(key, tassiRates);
    }

    const shopifyRates = tassiRatesToShopify(tassiRates.rates ?? []);
    console.info(
      `[carrier-service] ${shop} : ${shopifyRates.length} tarif(s) Tassi renvoyé(s)`,
    );

    return Response.json({ rates: shopifyRates });
  } catch (error) {
    // Boutique non configurée, Tassi injoignable, destination hors zone (422)…
    console.warn(
      `[carrier-service] ${shop} : aucun tarif Tassi :`,
      error instanceof Error ? error.message : error,
    );
    return noRates();
  }
};
