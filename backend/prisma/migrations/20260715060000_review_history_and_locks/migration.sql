ALTER TYPE "GenerationStatus" ADD VALUE IF NOT EXISTS 'SUSPICIOUS';

ALTER TABLE "GenerationJob"
  ADD COLUMN "assignedTo" TEXT,
  ADD COLUMN "lockExpiresAt" TIMESTAMP(3);

DROP INDEX IF EXISTS "GenerationOutput_jobId_key";
CREATE INDEX "GenerationOutput_jobId_createdAt_idx" ON "GenerationOutput"("jobId", "createdAt");
