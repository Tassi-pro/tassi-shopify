-- CreateTable
CREATE TABLE "QueuedPaidOrder" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "optionType" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueuedPaidOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QueuedPaidOrder_runAt_idx" ON "QueuedPaidOrder"("runAt");

-- CreateIndex
CREATE UNIQUE INDEX "QueuedPaidOrder_shop_shopifyOrderId_key" ON "QueuedPaidOrder"("shop", "shopifyOrderId");
