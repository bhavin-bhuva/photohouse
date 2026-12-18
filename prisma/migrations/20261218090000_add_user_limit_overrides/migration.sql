-- AlterTable
ALTER TABLE "User" ADD COLUMN "storageLimitOverride" BIGINT,
ADD COLUMN "maxEventsOverride" INTEGER;

-- Preserve only the latest manual limit when it differs from both plan sources.
UPDATE "User" u
SET "storageLimitOverride" = u."storageLimit"
WHERE (
  SELECT l."metadata"->>'newLimitBytes' FROM "AdminActivityLog" l
  WHERE l."action" = 'INCREASED_STORAGE_LIMIT' AND l."targetId" = u."id"
  ORDER BY l."createdAt" DESC LIMIT 1
) = u."storageLimit"::text
AND u."storageLimit" NOT IN (
  SELECT p."storageBytes" FROM "StripePlan" p
  WHERE p."isActive" AND p."tier" = COALESCE((SELECT s."planTier" FROM "Subscription" s WHERE s."userId" = u."id"), 'FREE')
  UNION ALL
  SELECT COALESCE(
    (SELECT ps."value"::bigint FROM "PlatformSettings" ps WHERE ps."key" = 'plan_storage_' || t.tier || '_bytes'),
    CASE t.tier WHEN 'studio' THEN 536870912000 WHEN 'pro' THEN 53687091200 ELSE 1073741824 END)
  FROM (SELECT lower(COALESCE((SELECT s."planTier"::text FROM "Subscription" s WHERE s."userId" = u."id"), 'FREE')) AS tier) t
);
