-- Add workflow enums.
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'READY', 'PROCESSING', 'COMPLETED');
CREATE TYPE "AssetRole" AS ENUM ('TEMPLATE', 'BLOUSE', 'GRADUATION');
CREATE TYPE "BatchStatus" AS ENUM ('READY', 'QUEUED', 'PROCESSING', 'PAUSED', 'COMPLETED', 'FAILED');
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'REJECTED', 'SUSPICIOUS');
ALTER TYPE "GenerationStatus" ADD VALUE IF NOT EXISTS 'DOWNLOADING';
ALTER TYPE "GenerationStatus" ADD VALUE IF NOT EXISTS 'AUTO_CHECK';

-- Expand campaigns and students with explicit workflow data.
ALTER TABLE "Campaign"
  ADD COLUMN "faculty" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "prompt" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "aspectRatio" TEXT NOT NULL DEFAULT '3:4',
  ADD COLUMN "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "Campaign" ALTER COLUMN "faculty" DROP DEFAULT;
ALTER TABLE "Campaign" ALTER COLUMN "prompt" DROP DEFAULT;

ALTER TABLE "Student"
  ADD COLUMN "blouseFileName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "graduationFileName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "consentConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "consentSource" TEXT;
ALTER TABLE "Student" ALTER COLUMN "blouseFileName" DROP DEFAULT;
ALTER TABLE "Student" ALTER COLUMN "graduationFileName" DROP DEFAULT;
DROP INDEX IF EXISTS "Student_studentCode_key";
CREATE UNIQUE INDEX "Student_campaignId_studentCode_key" ON "Student"("campaignId", "studentCode");
CREATE INDEX "Student_campaignId_className_idx" ON "Student"("campaignId", "className");

-- Make assets traceable to a campaign and use an explicit role enum.
ALTER TABLE "Asset"
  ADD COLUMN "fileName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "size" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "checksum" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "campaignId" TEXT;
UPDATE "Asset" AS asset
SET "campaignId" = student."campaignId"
FROM "Student" AS student
WHERE asset."studentId" = student."id";
ALTER TABLE "Asset" ALTER COLUMN "campaignId" SET NOT NULL;
ALTER TABLE "Asset" ALTER COLUMN "fileName" DROP DEFAULT;
ALTER TABLE "Asset" ALTER COLUMN "size" DROP DEFAULT;
ALTER TABLE "Asset" ALTER COLUMN "checksum" DROP DEFAULT;
ALTER TABLE "Asset" ALTER COLUMN "role" TYPE "AssetRole"
USING CASE UPPER("role")
  WHEN 'TEMPLATE' THEN 'TEMPLATE'::"AssetRole"
  WHEN 'BLOUSE' THEN 'BLOUSE'::"AssetRole"
  ELSE 'GRADUATION'::"AssetRole"
END;
CREATE UNIQUE INDEX "Asset_studentId_role_key" ON "Asset"("studentId", "role");
CREATE INDEX "Asset_campaignId_role_idx" ON "Asset"("campaignId", "role");
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Batches are the operational unit. Existing jobs, if any, are grouped in a legacy batch.
CREATE TABLE "GenerationBatch" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "BatchStatus" NOT NULL DEFAULT 'READY',
  "campaignId" TEXT NOT NULL,
  "totalJobs" INTEGER NOT NULL DEFAULT 0,
  "completedJobs" INTEGER NOT NULL DEFAULT 0,
  "failedJobs" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GenerationBatch_pkey" PRIMARY KEY ("id")
);
INSERT INTO "GenerationBatch" ("id", "name", "campaignId", "totalJobs", "updatedAt")
SELECT 'legacy-' || campaign."id", 'Dữ liệu cũ', campaign."id", COUNT(job."id"), CURRENT_TIMESTAMP
FROM "Campaign" AS campaign
LEFT JOIN "GenerationJob" AS job ON job."campaignId" = campaign."id"
GROUP BY campaign."id";

ALTER TABLE "GenerationJob"
  ADD COLUMN "batchId" TEXT,
  ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'imagefx',
  ADD COLUMN "model" TEXT NOT NULL DEFAULT 'NARWHAL',
  ADD COLUMN "autoCheckResult" JSONB;
UPDATE "GenerationJob" SET "batchId" = 'legacy-' || "campaignId";
ALTER TABLE "GenerationJob" ALTER COLUMN "batchId" SET NOT NULL;
CREATE UNIQUE INDEX "GenerationJob_batchId_studentId_key" ON "GenerationJob"("batchId", "studentId");
CREATE INDEX "GenerationJob_campaignId_status_idx" ON "GenerationJob"("campaignId", "status");
CREATE INDEX "GenerationJob_batchId_status_idx" ON "GenerationJob"("batchId", "status");
CREATE INDEX "GenerationBatch_campaignId_status_idx" ON "GenerationBatch"("campaignId", "status");
ALTER TABLE "GenerationBatch" ADD CONSTRAINT "GenerationBatch_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "GenerationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Persist output metadata, review decisions and audit history.
CREATE TABLE "GenerationOutput" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "checksum" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GenerationOutput_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GenerationOutput_jobId_key" ON "GenerationOutput"("jobId");

CREATE TABLE "Review" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "outputId" TEXT NOT NULL,
  "decision" "ReviewDecision" NOT NULL,
  "reason" TEXT,
  "reviewer" TEXT NOT NULL,
  "assignedTo" TEXT,
  "lockExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Review_jobId_createdAt_idx" ON "Review"("jobId", "createdAt");
CREATE INDEX "Review_assignedTo_lockExpiresAt_idx" ON "Review"("assignedTo", "lockExpiresAt");

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

ALTER TABLE "GenerationOutput" ADD CONSTRAINT "GenerationOutput_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_outputId_fkey" FOREIGN KEY ("outputId") REFERENCES "GenerationOutput"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Align existing relations with campaign-level cleanup.
ALTER TABLE "Student" DROP CONSTRAINT IF EXISTS "Student_campaignId_fkey";
ALTER TABLE "Student" ADD CONSTRAINT "Student_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Asset" DROP CONSTRAINT IF EXISTS "Asset_studentId_fkey";
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GenerationJob" DROP CONSTRAINT IF EXISTS "GenerationJob_campaignId_fkey";
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GenerationJob" DROP CONSTRAINT IF EXISTS "GenerationJob_studentId_fkey";
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Campaign_status_createdAt_idx" ON "Campaign"("status", "createdAt");
