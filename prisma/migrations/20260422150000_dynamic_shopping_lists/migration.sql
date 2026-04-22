-- AlterTable: add checkedIngredients to ShoppingList for dynamic item tracking
ALTER TABLE "ShoppingList" ADD COLUMN "checkedIngredients" JSONB;

-- AlterTable: add isManual flag to ShoppingItem to distinguish manual additions
ALTER TABLE "ShoppingItem" ADD COLUMN "isManual" BOOLEAN NOT NULL DEFAULT false;

-- Mark all existing ShoppingItems as non-manual (they were snapshot-generated)
-- They will be ignored by the new dynamic GET endpoint
