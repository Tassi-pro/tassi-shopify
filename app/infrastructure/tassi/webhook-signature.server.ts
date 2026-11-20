/**
 * Verification of Tassi webhooks.
 *
 * Header format: "Tassi-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>".
 * The HMAC covers "<t>.<raw body>", so the RAW body must be verified, before any JSON.parse.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { TassiSignatureError } from "./errors";

const DEFAULT_TOLERANCE_SECONDS = 5 * 60;

export interface TassiEvent {
  id: number;
  type: string;
  created_at: string;
  data: { object: Record<string, unknown> };
  [key: string]: unknown;
}

interface VerifyOptions {
  /** Maximum accepted gap between t and now, in seconds (5 min by default). */
  toleranceSeconds?: number;
  /** Current time in Unix seconds (for tests). */
  now?: number;
}

interface ParsedSignatureHeader {
  timestamp: number;
  signatures: string[];
}

export function signTassiPayload(payload: string, timestamp: number, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

/**
 * Verifies a webhook signature. Pass the RAW body, before any JSON.parse.
 * secrets: one secret, or [old, new] during a rotation.
 */
export function verifyTassiSignature(
  payload: string,
  header: string | null | undefined,
  secrets: string | string[],
  options: VerifyOptions = {},
): void {
  const candidateSecrets = (Array.isArray(secrets) ? secrets : [secrets]).filter((secret) => secret !== "");
  if (candidateSecrets.length === 0) throw new Error("Aucun secret de webhook fourni.");

  const { timestamp, signatures } = parseSignatureHeader(header);
  assertFreshTimestamp(timestamp, options);

  const matches = candidateSecrets.some((secret) =>
    signatures.some((signature) => hexEquals(signature, signTassiPayload(payload, timestamp, secret))),
  );
  if (!matches) {
    throw new TassiSignatureError(
      "Signature invalide : mauvais secret, ou corps modifié avant la vérification (il faut le corps brut).",
    );
  }
}

/** Verifies, then decodes the event. */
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

function parseSignatureHeader(header: string | null | undefined): ParsedSignatureHeader {
  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of (header ?? "").split(",")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;

    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t" && /^\d+$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && value !== "") signatures.push(value.toLowerCase());
  }

  if (timestamp === null || signatures.length === 0) {
    throw new TassiSignatureError("En-tête Tassi-Signature absent ou mal formé.");
  }

  return { timestamp, signatures };
}

/** Rejects replayed or delayed webhooks. */
function assertFreshTimestamp(timestamp: number, options: VerifyOptions): void {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS)) {
    throw new TassiSignatureError(
      "Horodatage hors tolérance : webhook trop ancien, rejoué, ou horloge du serveur décalée.",
    );
  }
}

/** Constant-time comparison, so the response time leaks nothing about the expected signature. */
function hexEquals(receivedHex: string, expectedHex: string): boolean {
  const received = Buffer.from(receivedHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");

  // timingSafeEqual requires two buffers of the same length.
  return received.length === expected.length && timingSafeEqual(received, expected);
}
