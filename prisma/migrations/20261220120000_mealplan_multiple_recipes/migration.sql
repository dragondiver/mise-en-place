-- Mehrere Rezepte pro Mahlzeit: der Schlüssel bekommt recipeId dazu.
-- Jede bisher gültige Zeile erfüllt auch den neuen Schlüssel, es gehen keine Daten verloren.

-- AlterTable
ALTER TABLE "MealPlan" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- DropIndex
DROP INDEX "MealPlan_familyId_date_mealType_key";

-- CreateIndex
CREATE UNIQUE INDEX "MealPlan_familyId_date_mealType_recipeId_key" ON "MealPlan"("familyId", "date", "mealType", "recipeId");
