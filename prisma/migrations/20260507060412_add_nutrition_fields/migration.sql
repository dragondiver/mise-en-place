-- AlterTable
ALTER TABLE "Recipe" ADD COLUMN "caloriesPerServing" DECIMAL(65,30),
ADD COLUMN "proteinPerServing" DECIMAL(65,30),
ADD COLUMN "fatPerServing" DECIMAL(65,30),
ADD COLUMN "saturatedFatPerServing" DECIMAL(65,30),
ADD COLUMN "carbsPerServing" DECIMAL(65,30),
ADD COLUMN "sugarPerServing" DECIMAL(65,30),
ADD COLUMN "fiberPerServing" DECIMAL(65,30);
