-- #169: Hauptzutaten als Kernnamen, von der KI pro Rezept beurteilt. Leer = noch nicht beurteilt.
ALTER TABLE "Recipe" ADD COLUMN "mainIngredients" TEXT[] DEFAULT ARRAY[]::TEXT[];
