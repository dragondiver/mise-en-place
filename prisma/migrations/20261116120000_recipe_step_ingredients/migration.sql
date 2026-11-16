-- #221: Zuordnung Schritt -> Zutaten für die Koch-Ansicht, vom Modell berechnet. NULL = nicht berechnet.
ALTER TABLE "Recipe" ADD COLUMN "stepIngredients" JSONB;
