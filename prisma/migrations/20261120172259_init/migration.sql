-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopSettings" (
    "shop" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'sandbox',
    "apiKeyEncrypted" TEXT,
    "pickupPointId" INTEGER,
    "carrierServiceId" TEXT,
    "carrierCallbackUrl" TEXT,
    "tassiWebhookId" INTEGER,
    "tassiWebhookSecretEncrypted" TEXT,
    "tassiWebhookUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopSettings_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "TassiShipment" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "optionType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "tassiShipmentId" INTEGER,
    "trackingNumber" TEXT,
    "error" TEXT,
    "tassiStatus" TEXT,
    "tassiStatusAt" TIMESTAMP(3),
    "shopifyFulfillmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TassiShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TassiWebhookEvent" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "eventId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TassiWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TassiShipment_shop_tassiShipmentId_idx" ON "TassiShipment"("shop", "tassiShipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "TassiShipment_shop_shopifyOrderId_key" ON "TassiShipment"("shop", "shopifyOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "TassiWebhookEvent_shop_eventId_key" ON "TassiWebhookEvent"("shop", "eventId");
