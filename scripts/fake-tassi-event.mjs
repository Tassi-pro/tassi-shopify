import { createDecipheriv, createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { Buffer } from "node:buffer";
import process from "node:process";

const [shipmentId, status = "picked_up"] = process.argv.slice(2);
if (!shipmentId) {
  console.error("Usage : node --env-file=.env scripts/fake-tassi-event.mjs <id expédition Tassi> <statut>");
  process.exit(1);
}

// 1. L'expédition et les réglages de sa boutique
const prisma = new PrismaClient();
const shipment = await prisma.tassiShipment.findFirst({ where: { tassiShipmentId: Number(shipmentId) } });
const settings = shipment ? await prisma.shopSettings.findUnique({ where: { shop: shipment.shop } }) : null;
await prisma.$disconnect();

if (!shipment) throw new Error(`L'expédition Tassi ${shipmentId} est inconnue de l'app.`);
if (!settings?.tassiWebhookSecretEncrypted || !settings.tassiWebhookUrl) {
  throw new Error("Aucun webhook Tassi enregistré pour cette boutique : ouvrez l'app d'abord.");
}

// 2. Déchiffrement du secret (même format que app/tassi/crypto.server.ts : v1:iv:tag:données)
const [, iv, tag, data] = settings.tassiWebhookSecretEncrypted.split(":");
const decipher = createDecipheriv(
  "aes-256-gcm",
  Buffer.from(process.env.TASSI_ENCRYPTION_KEY ?? "", "base64"),
  Buffer.from(iv, "base64"),
);
decipher.setAuthTag(Buffer.from(tag, "base64"));
const secret = Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");

// 3. L'événement, signé : v1 = HMAC-SHA256 hex de "<t>.<corps>"
const event = {
  id: 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000), // grand id : pas de collision avec les vrais
  type: `package.${status}`,
  created_at: new Date().toISOString(),
  data: { object: { id: shipment.tassiShipmentId, status, tracking_number: shipment.trackingNumber } },
};
const body = JSON.stringify(event);
const t = Math.floor(Date.now() / 1000);
const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

// 4. Envoi à l'app
const target = process.env.WEBHOOK_URL ?? settings.tassiWebhookUrl;
const response = await fetch(target, {
  method: "POST",
  headers: { "Content-Type": "application/json", "Tassi-Signature": `t=${t},v1=${v1}` },
  body,
});
console.log(`${event.type} (événement ${event.id}) → ${response.status} ${await response.text()}`);
