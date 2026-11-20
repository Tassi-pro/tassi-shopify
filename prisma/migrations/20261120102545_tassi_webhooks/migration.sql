-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN "tassiWebhookId" INTEGER;
ALTER TABLE "ShopSettings" ADD COLUMN "tassiWebhookSecretEncrypted" TEXT;
ALTER TABLE "ShopSettings" ADD COLUMN "tassiWebhookUrl" TEXT;

-- AlterTable
ALTER TABLE "TassiShipment" ADD COLUMN "tassiStatus" TEXT;
ALTER TABLE "TassiShipment" ADD COLUMN "tassiStatusAt" DATETIME;

-- CreateTable
CREATE TABLE "TassiWebhookEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "shop" TEXT NOT NULL,
    "eventId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "TassiWebhookEvent_shop_eventId_key" ON "TassiWebhookEvent"("shop", "eventId");

-- CreateIndex
CREATE INDEX "TassiShipment_shop_tassiShipmentId_idx" ON "TassiShipment"("shop", "tassiShipmentId");
