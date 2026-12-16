-- Kochbuch (#157): Küche, Diät und Saison je Rezept. Rein additiv, bestehende Zeilen
-- bleiben unberührt (NULL bzw. leere Liste = noch nicht beurteilt).
CREATE TYPE "Diet" AS ENUM ('vegan', 'vegetarisch', 'fleisch');
ALTER TABLE "Recipe" ADD COLUMN "cuisine" TEXT;
ALTER TABLE "Recipe" ADD COLUMN "diet" "Diet";
ALTER TABLE "Recipe" ADD COLUMN "seasonMonths" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
