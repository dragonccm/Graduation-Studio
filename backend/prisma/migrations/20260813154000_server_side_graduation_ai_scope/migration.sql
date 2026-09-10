ALTER TABLE "Student"
ADD COLUMN "graduationAiSelected" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Student_campaignId_graduationAiSelected_idx"
ON "Student"("campaignId", "graduationAiSelected");
