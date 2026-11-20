/**
 * Tassi webhooks: a package changed status.
 *
 * 2xx: handled or ignored (duplicate, ping, unknown package).
 * 400: invalid signature. 404: unknown shop.
 * 500: Shopify could not be updated; Tassi resends the event later.
 */
import type { ActionFunctionArgs } from "react-router";

import { handleTassiEvent, type TassiEventOutcome } from "../application/tassi-webhook/handle-tassi-event.server";

const RESPONSES: Record<TassiEventOutcome, () => Response> = {
  handled: () => new Response(),
  unknown_shop: () => new Response("Boutique inconnue", { status: 404 }),
  invalid_signature: () => new Response("Signature invalide", { status: 400 }),
  retry_later: () => new Response("Mise à jour Shopify impossible, réessayer", { status: 500 }),
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const outcome = await handleTassiEvent({
    shop: params.shop ?? "",
    payload: await request.text(),
    signatureHeader: request.headers.get("Tassi-Signature"),
  });

  return RESPONSES[outcome]();
};
