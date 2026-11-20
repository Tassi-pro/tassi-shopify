-- CreateTable
CREATE TABLE "TassiShipment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "optionType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "tassiShipmentId" INTEGER,
    "trackingNumber" TEXT,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "TassiShipment_shop_shopifyOrderId_key" ON "TassiShipment"("shop", "shopifyOrderId");
