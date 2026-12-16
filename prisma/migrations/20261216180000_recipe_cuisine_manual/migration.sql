-- Küche von Hand gesetzt (#157). Rein additiv, Vorgabe false: Alle vorhandenen Rezepte bleiben KI-beurteilt.
ALTER TABLE "Recipe" ADD COLUMN "cuisineManual" BOOLEAN NOT NULL DEFAULT false;
