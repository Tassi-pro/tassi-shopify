/**
 * Sends a fake, correctly signed Tassi "package.<status>" event to the app, to test the
 * webhook and the Shopify fulfillment without waiting for a real carrier.
 *
 * Usage: node --env-file=.env scripts/fake-tassi-event.mjs <Tassi shipment id> [status]
 * WEBHOOK_URL overrides the URL registered on Tassi (e.g. http://localhost:<port>/webhooks/tassi/<shop>).
 */
import { createDecipheriv, createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { Buffer } from "node:buffer";
import process from "node:process";

const [shipmentId, status = "picked_up"] = process.argv.slice(2);
if (!shipmentId) {
  console.error("Usage : node --env-file=.env scripts/fake-tassi-event.mjs <id expédition Tassi> <statut>");
  process.exit(1);
}

// 1. The shipment and its shop's settings
const prisma = new PrismaClient();
const shipment = await prisma.tassiShipment.findFirst({ where: { tassiShipmentId: Number(shipmentId) } });
const settings = shipment ? await prisma.shopSettings.findUnique({ where: { shop: shipment.shop } }) : null;
await prisma.$disconnect();

if (!shipment) throw new Error(`L'expédition Tassi ${shipmentId} est inconnue de l'app.`);
if (!settings?.tassiWebhookSecretEncrypted || !settings.tassiWebhookUrl) {
  throw new Error("Aucun webhook Tassi enregistré pour cette boutique : ouvrez l'app d'abord.");
}

// 2. Decrypt the secret (same format as app/infrastructure/crypto/secret-cipher.server.ts: v1:iv:tag:data)
const [, iv, tag, data] = settings.tassiWebhookSecretEncrypted.split(":");
const decipher = createDecipheriv(
  "aes-256-gcm",
  Buffer.from(process.env.TASSI_ENCRYPTION_KEY ?? "", "base64"),
  Buffer.from(iv, "base64"),
);
decipher.setAuthTag(Buffer.from(tag, "base64"));
const secret = Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");

// 3. The signed event: v1 = hex HMAC-SHA256 of "<t>.<body>"
const event = {
  id: 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000), // large id: no collision with real events
  type: `package.${status}`,
  created_at: new Date().toISOString(),
  data: { object: { id: shipment.tassiShipmentId, status, tracking_number: shipment.trackingNumber } },
};
const body = JSON.stringify(event);
const t = Math.floor(Date.now() / 1000);
const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

// 4. Send it to the app
const target = process.env.WEBHOOK_URL ?? settings.tassiWebhookUrl;
const response = await fetch(target, {
  method: "POST",
  headers: { "Content-Type": "application/json", "Tassi-Signature": `t=${t},v1=${v1}` },
  body,
});
console.log(`${event.type} (événement ${event.id}) → ${response.status} ${await response.text()}`);
