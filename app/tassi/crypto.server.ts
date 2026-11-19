/**
 * Chiffrement des clés API Tassi des marchands avant leur stockage en base.
 *
 * Algorithme : AES-256-GCM. Il chiffre ET détecte toute modification :
 * une valeur altérée en base fait échouer le déchiffrement au lieu de donner
 * une clé fausse.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

function key(): Buffer {
  const raw = process.env.TASSI_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("TASSI_ENCRYPTION_KEY n'est pas configurée (générer avec : openssl rand -base64 32).");
  }
  const buffer = Buffer.from(raw, "base64");
  if (buffer.length !== 32) {
    throw new Error("TASSI_ENCRYPTION_KEY doit faire 32 octets encodés en base64 (openssl rand -base64 32).");
  }

  return buffer;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12); // nouveau à chaque chiffrement : deux chiffrements de la même clé diffèrent
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [VERSION, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(":");
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, encrypted] = stored.split(":");
  if (version !== VERSION || !iv || !tag || !encrypted) {
    throw new Error("Valeur chiffrée illisible.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));

  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64")), decipher.final()]).toString("utf8");
}

/** "tassi_sec_mkp_0000…abcd" → "tassi_sec_…abcd" : pour afficher la clé sans la révéler. */
export function maskSecret(plain: string): string {
  return plain.length <= 14 ? "••••" : `${plain.slice(0, 10)}…${plain.slice(-4)}`;
}
