-- AlterTable
ALTER TABLE "User" ADD COLUMN "storageLimitOverride" BIGINT,
ADD COLUMN "maxEventsOverride" INTEGER;

-- Keep limits a super admin already set by hand (still in effect = same value as the logged one)
UPDATE "User" u
SET "storageLimitOverride" = u."storageLimit"
WHERE EXISTS (
  SELECT 1 FROM "AdminActivityLog" l
  WHERE l."action" = 'INCREASED_STORAGE_LIMIT'
    AND l."targetId" = u."id"
    AND l."metadata"->>'newLimitBytes' = u."storageLimit"::text
);
