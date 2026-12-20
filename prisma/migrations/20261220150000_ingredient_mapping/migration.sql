-- Zuordnung Rohname -> Einkaufsname je Familie (#370). Reine Ergänzung: neue Tabelle, keine bestehende Zeile wird angefasst.

-- CreateTable
CREATE TABLE "IngredientMapping" (
    "id" TEXT NOT NULL,
    "rawKey" TEXT NOT NULL,
    "rawName" TEXT NOT NULL,
    "shoppingName" TEXT NOT NULL,
    "category" TEXT,
    "handling" TEXT NOT NULL DEFAULT 'normal',
    "part" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ai',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "familyId" TEXT NOT NULL,

    CONSTRAINT "IngredientMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IngredientMapping_familyId_rawKey_key" ON "IngredientMapping"("familyId", "rawKey");

-- AddForeignKey
ALTER TABLE "IngredientMapping" ADD CONSTRAINT "IngredientMapping_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;
