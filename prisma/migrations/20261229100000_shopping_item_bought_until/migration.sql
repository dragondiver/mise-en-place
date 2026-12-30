-- AlterTable
ALTER TABLE "ShoppingItem" ADD COLUMN "boughtUntil" DATE;
ALTER TABLE "ShoppingItem" ADD COLUMN "recipeAmounts" JSONB NOT NULL DEFAULT '{}';
