-- AlterEnum
ALTER TYPE "RecipeSource" ADD VALUE 'imported';

-- DropForeignKey
ALTER TABLE "Invitation" DROP CONSTRAINT "Invitation_inviteeId_fkey";

-- AlterTable
ALTER TABLE "Ingredient" ALTER COLUMN "category" SET DEFAULT 'Sonstiges';

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_inviteeId_fkey" FOREIGN KEY ("inviteeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
