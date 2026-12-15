-- Reihenfolge der Zutaten (#231): neue Spalte, dann die heutige Reihenfolge
-- (physische Reihenfolge je Rezept) als 0..n-1 festschreiben.
ALTER TABLE "RecipeIngredient" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

UPDATE "RecipeIngredient" AS ri
SET "position" = n.pos
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "recipeId" ORDER BY ctid) - 1 AS pos
  FROM "RecipeIngredient"
) AS n
WHERE ri."id" = n."id";
