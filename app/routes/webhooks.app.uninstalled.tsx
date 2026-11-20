import type { ActionFunctionArgs } from "react-router";

import { uninstallApp } from "../application/app-lifecycle/uninstall-app.server";
import { createLogger } from "../infrastructure/logging/logger.server";
import { authenticate } from "../shopify.server";

const logger = createLogger("app/uninstalled");

/**
 * Webhook requests can arrive several times, even after the app was already uninstalled:
 * every step of the use case is safe to repeat.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  logger.info(`${shop} : app désinstallée`);

  await uninstallApp(shop);

  return new Response();
};
