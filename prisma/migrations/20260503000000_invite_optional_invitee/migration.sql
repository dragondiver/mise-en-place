ALTER TABLE "Invitation" ALTER COLUMN "inviteeId" DROP NOT NULL;
ALTER TABLE "Invitation" ADD COLUMN "inviteeEmail" TEXT;
