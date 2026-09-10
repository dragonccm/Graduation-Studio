-- Keep the PostgreSQL enum aligned with the Prisma schema and the campaign
-- template roles used by the graduation workflow.
ALTER TYPE "AssetRole" ADD VALUE IF NOT EXISTS 'DIPLOMA_TEMPLATE';
