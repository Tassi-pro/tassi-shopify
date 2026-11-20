/**
 * GDPR webhooks (customers/data_request, customers/redact, shop/redact).
 *
 * authenticate.webhook checks the signature and answers 401 itself when it is wrong.
 */
import type { ActionFunctionArgs } from "react-router";

import { handleComplianceRequest } from "../application/app-lifecycle/handle-compliance-request.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  await handleComplianceRequest({ shop, topic, payload });

  return new Response();
};
