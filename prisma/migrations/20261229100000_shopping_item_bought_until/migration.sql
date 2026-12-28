-- AlterTable
ALTER TABLE "ShoppingItem" ADD COLUMN "boughtUntil" DATE;
ALTER TABLE "ShoppingItem" ADD COLUMN "recipeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
