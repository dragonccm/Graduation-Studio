-- AlterEnum
ALTER TYPE "GenerationStatus" ADD VALUE 'CUTOUT_PROCESSING' BEFORE 'GENERATED';

-- CreateEnum
CREATE TYPE "OutputKind" AS ENUM ('GENERATED', 'CUTOUT', 'FRAMED');

-- AlterTable
ALTER TABLE "GenerationOutput" ADD COLUMN "kind" "OutputKind" NOT NULL DEFAULT 'GENERATED';

-- CreateIndex
CREATE INDEX "GenerationOutput_jobId_kind_createdAt_idx" ON "GenerationOutput"("jobId", "kind", "createdAt");
