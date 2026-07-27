-- Keep the complete normalized source payload so exports and recovery do not
-- depend on the external student API remaining available.
ALTER TABLE "Student" ADD COLUMN "sourceData" JSONB;
