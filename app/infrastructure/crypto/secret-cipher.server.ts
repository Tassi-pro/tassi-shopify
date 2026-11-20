/**
 * Encryption of the merchants' Tassi API keys before they are stored in the database.
 *
 * Algorithm: AES-256-GCM. It encrypts AND detects any tampering: a value altered
 * in the database makes decryption fail instead of producing a wrong key.
 *
 * Stored format: "v1:<iv>:<auth tag>:<ciphertext>", each part in base64.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { encryptionKeyBase64 } from "../config/env.server";

const FORMAT_VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const SEPARATOR = ":";

const MASK_VISIBLE_START = 10;
const MASK_VISIBLE_END = 4;
const MASK_MIN_LENGTH = 14;

export function encryptSecret(plain: string): string {
  // A fresh IV each time: encrypting the same key twice gives two different values.
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [FORMAT_VERSION, iv, tag, encrypted]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(SEPARATOR);
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, encrypted] = stored.split(SEPARATOR);
  if (version !== FORMAT_VERSION || !iv || !tag || !encrypted) {
    throw new Error("Valeur chiffrée illisible.");
  }

  const decipher = createDecipheriv(ALGORITHM, encryptionKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));

  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64")), decipher.final()]).toString("utf8");
}

/** "tassi_sec_mkp_0000…abcd" → "tassi_sec_…abcd": shows the key without revealing it. */
export function maskSecret(plain: string): string {
  if (plain.length <= MASK_MIN_LENGTH) return "••••";

  return `${plain.slice(0, MASK_VISIBLE_START)}…${plain.slice(-MASK_VISIBLE_END)}`;
}

function encryptionKey(): Buffer {
  const key = Buffer.from(encryptionKeyBase64(), "base64");
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error("TASSI_ENCRYPTION_KEY doit faire 32 octets encodés en base64 (openssl rand -base64 32).");
  }

  return key;
}
