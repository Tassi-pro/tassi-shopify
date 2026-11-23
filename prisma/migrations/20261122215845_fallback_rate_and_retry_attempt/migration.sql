-- AlterTable
ALTER TABLE "ShopSettings" ADD COLUMN     "fallbackRateCents" INTEGER;

-- AlterTable
ALTER TABLE "TassiShipment" ADD COLUMN     "attempt" INTEGER NOT NULL DEFAULT 1;
