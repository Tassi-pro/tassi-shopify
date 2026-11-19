import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";

const KEY = "tassi_sec_mkp_0000000000000000000000000000abcd"; // fausse clé, jamais une vraie dans un test

describe("chiffrement des clés API", () => {
  const original = process.env.TASSI_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.TASSI_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });

  afterEach(() => {
    process.env.TASSI_ENCRYPTION_KEY = original;
  });

  it("déchiffre ce qu'il a chiffré", () => {
    expect(decryptSecret(encryptSecret(KEY))).toBe(KEY);
  });

  it("ne stocke jamais la clé en clair", () => {
    const stored = encryptSecret(KEY);

    expect(stored).not.toContain("tassi_sec");
    expect(stored.startsWith("v1:")).toBe(true);
  });

  it("donne un résultat différent à chaque chiffrement", () => {
    expect(encryptSecret(KEY)).not.toBe(encryptSecret(KEY));
  });

  it("détecte une valeur modifiée en base", () => {
    const parts = encryptSecret(KEY).split(":");
    const data = Buffer.from(parts[3], "base64");
    data[0] ^= 1; // on change un seul bit
    parts[3] = data.toString("base64");

    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("refuse de déchiffrer avec une autre clé de chiffrement", () => {
    const stored = encryptSecret(KEY);
    process.env.TASSI_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    expect(() => decryptSecret(stored)).toThrow();
  });

  it("exige une clé de chiffrement valide", () => {
    process.env.TASSI_ENCRYPTION_KEY = "trop-courte";

    expect(() => encryptSecret(KEY)).toThrow(/32 octets/);
  });

  it("masque la clé pour l'affichage", () => {
    expect(maskSecret(KEY)).toBe("tassi_sec_…abcd");
  });
});
