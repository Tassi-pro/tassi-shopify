import { SANDBOX_URL } from "./client.server";

export type TassiEnvironment = "sandbox" | "production";

/** Environnement donné à une boutique qui vient d'installer l'app. */
export function defaultTassiEnvironment(): TassiEnvironment {
  return process.env.TASSI_DEFAULT_ENVIRONMENT === "production" ? "production" : "sandbox";
}

/** Ce serveur a-t-il le droit d'appeler l'API de production ? */
export function productionAllowed(): boolean {
  return process.env.TASSI_ALLOW_PRODUCTION === "true";
}

/** Traduit l'environnement choisi par le marchand en URL d'API. */
export function tassiBaseUrl(environment: TassiEnvironment): string {
  if (environment === "sandbox") {
    return process.env.TASSI_SANDBOX_URL ?? SANDBOX_URL;
  }

  if (!productionAllowed()) {
    throw new Error("Ce serveur n'est pas autorisé à appeler l'API de production (TASSI_ALLOW_PRODUCTION).");
  }

  const url = process.env.TASSI_PRODUCTION_URL;
  if (!url) {
    throw new Error("TASSI_PRODUCTION_URL n'est pas configurée sur le serveur.");
  }

  return url;
}
