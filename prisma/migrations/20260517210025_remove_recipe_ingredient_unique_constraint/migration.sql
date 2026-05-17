-- DropIndex
DROP INDEX "RecipeIngredient_recipeId_ingredientId_key";

-- CreateIndex
CREATE INDEX "RecipeIngredient_recipeId_idx" ON "RecipeIngredient"("recipeId");
