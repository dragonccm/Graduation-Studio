-- Outfit synthesis: students often submit only one source photo (gown, blouse
-- or casual). Sources are now classified, and a missing outfit is generated and
-- reviewed before it can feed banner generation. See plan.md section 18.

-- New enums. Postgres forbids using a value added to an existing enum in the
-- same transaction, so CASUAL/UNCLASSIFIED are only declared here, never
-- written to by this migration.
CREATE TYPE "AssetOrigin" AS ENUM ('UPLOADED', 'SYNTHESIZED');
CREATE TYPE "JobSlot" AS ENUM ('BANNER', 'OUTFIT_BLOUSE', 'OUTFIT_GRADUATION');
CREATE TYPE "BatchKind" AS ENUM ('BANNER', 'OUTFIT');
ALTER TYPE "AssetRole" ADD VALUE IF NOT EXISTS 'CASUAL';
ALTER TYPE "AssetRole" ADD VALUE IF NOT EXISTS 'UNCLASSIFIED';

-- Outfit prompts are per campaign and separate from the banner prompt.
ALTER TABLE "Campaign"
  ADD COLUMN "blousePrompt" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "graduationPrompt" TEXT NOT NULL DEFAULT '';

-- A student may now legitimately arrive with only one photo, so the two file
-- name columns stop being mandatory.
ALTER TABLE "Student" ALTER COLUMN "blouseFileName" DROP NOT NULL;
ALTER TABLE "Student" ALTER COLUMN "graduationFileName" DROP NOT NULL;

-- Assets record how they came to exist and who labelled them.
ALTER TABLE "Asset"
  ADD COLUMN "origin" "AssetOrigin" NOT NULL DEFAULT 'UPLOADED',
  ADD COLUMN "classifiedBy" TEXT,
  ADD COLUMN "classificationConfidence" DOUBLE PRECISION,
  ADD COLUMN "sourceAssetId" TEXT;

-- Existing student photos were labelled by the folder the operator uploaded
-- them into, which is an operator decision.
UPDATE "Asset" SET "classifiedBy" = 'operator' WHERE "studentId" IS NOT NULL;

-- One student can hold several UNCLASSIFIED photos at once, so uniqueness per
-- [student, role] no longer holds. "One usable asset per role" moves to the
-- service layer; the index stays for lookups.
DROP INDEX IF EXISTS "Asset_studentId_role_key";
CREATE INDEX "Asset_studentId_role_idx" ON "Asset"("studentId", "role");
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_sourceAssetId_fkey" FOREIGN KEY ("sourceAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Outfit batches are tracked separately from banner batches.
ALTER TABLE "GenerationBatch" ADD COLUMN "kind" "BatchKind" NOT NULL DEFAULT 'BANNER';

-- slot discriminates banner jobs from the two outfit jobs. It is NOT NULL so
-- the anti-duplicate constraint keeps working: a nullable target_role would let
-- Postgres treat every NULL as distinct and silently allow duplicate banner jobs.
ALTER TABLE "GenerationJob"
  ADD COLUMN "slot" "JobSlot" NOT NULL DEFAULT 'BANNER',
  ADD COLUMN "sourceAssetId" TEXT;
DROP INDEX IF EXISTS "GenerationJob_batchId_studentId_key";
CREATE UNIQUE INDEX "GenerationJob_batchId_studentId_slot_key" ON "GenerationJob"("batchId", "studentId", "slot");
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_sourceAssetId_fkey" FOREIGN KEY ("sourceAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
