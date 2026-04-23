-- DropTable
DROP TABLE IF EXISTS "PantryItem";

-- AlterTable
ALTER TABLE "Family" ADD COLUMN "shoppingStandards" JSONB;

-- Remove pantryItems relation from Ingredient (no schema change needed, just dropping the table)
