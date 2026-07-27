ALTER TABLE "Student"
ADD COLUMN "externalRecordId" TEXT,
ADD COLUMN "faculty" TEXT,
ADD COLUMN "major" TEXT,
ADD COLUMN "ceremonyYear" INTEGER,
ADD COLUMN "attending" BOOLEAN,
ADD COLUMN "registrationStatus" TEXT,
ADD COLUMN "photoUrl" TEXT,
ADD COLUMN "photoEditPreference" TEXT,
ADD COLUMN "recordSource" TEXT;

CREATE INDEX "Student_campaignId_ceremonyYear_idx"
ON "Student"("campaignId", "ceremonyYear");
