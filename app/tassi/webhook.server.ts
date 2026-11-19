/**
 * Vérification des webhooks Tassi.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { TassiSignatureError } from "./errors";

export interface TassiEvent {
  id: number;
  type: string;
  created_at: string;
  data: { object: Record<string, unknown> };
  [key: string]: unknown;
}

interface VerifyOptions {
  /** Écart maximal accepté entre t et maintenant, en secondes (5 min par défaut). */
  toleranceSeconds?: number;
  /** Heure actuelle en secondes Unix (pour les tests). */
  now?: number;
}

export function signTassiPayload(payload: string, timestamp: number, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

/**
 * Vérifie la signature d'un webhook. Passer le corps BRUT, avant tout JSON.parse.
 * secrets : un secret, ou [ancien, nouveau] pendant une rotation.
 */
export function verifyTassiSignature(
  payload: string,
  header: string | null | undefined,
  secrets: string | string[],
  options: VerifyOptions = {},
): void {
  const list = (Array.isArray(secrets) ? secrets : [secrets]).filter((s) => s !== "");
  if (list.length === 0) throw new Error("Aucun secret de webhook fourni.");

  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of (header ?? "").split(",")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === "t" && /^\d+$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && value !== "") signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) {
    throw new TassiSignatureError("En-tête Tassi-Signature absent ou mal formé.");
  }

  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? 300)) {
    throw new TassiSignatureError(
      "Horodatage hors tolérance : webhook trop ancien, rejoué, ou horloge du serveur décalée.",
    );
  }

  for (const secret of list) {
    const expected = Buffer.from(signTassiPayload(payload, timestamp, secret), "hex");
    for (const signature of signatures) {
      const received = Buffer.from(signature, "hex");
      // timingSafeEqual exige deux tampons de même longueur.
      if (received.length === expected.length && timingSafeEqual(received, expected)) return;
    }
  }

  throw new TassiSignatureError(
    "Signature invalide : mauvais secret, ou corps modifié avant la vérification (il faut le corps brut).",
  );
}

/** Vérifie puis décode l'événement. */
export function constructTassiEvent(
  payload: string,
  header: string | null | undefined,
  secrets: string | string[],
  options: VerifyOptions = {},
): TassiEvent {
  verifyTassiSignature(payload, header, secrets, options);

  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch (error) {
    throw new TassiSignatureError("Corps du webhook illisible.", { cause: error });
  }
  if (!event || typeof event !== "object" || !("id" in event) || !("type" in event)) {
    throw new TassiSignatureError("Le corps du webhook n'est pas un événement Tassi.");
  }

  return event as TassiEvent;
}
