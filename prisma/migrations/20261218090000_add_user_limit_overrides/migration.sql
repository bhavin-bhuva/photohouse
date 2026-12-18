-- AlterTable
ALTER TABLE "User" ADD COLUMN "storageLimitOverride" BIGINT,
ADD COLUMN "maxEventsOverride" INTEGER;

-- Preserve only the latest manual limit when it differs from both plan sources.
UPDATE "User" u
SET "storageLimitOverride" = u."storageLimit",
    "storageLimit" = p."planLimit"
FROM (
  SELECT x."id", x."settingLimit",
    COALESCE((SELECT sp."storageBytes" FROM "StripePlan" sp WHERE sp."isActive" AND sp."tier" = x."tier" LIMIT 1), x."settingLimit") AS "planLimit", x."tier"
  FROM (
    SELECT us."id", t."tier",
      COALESCE(
        (SELECT ps."value"::bigint FROM "PlatformSettings" ps WHERE ps."key" = 'plan_storage_' || lower(t."tier"::text) || '_bytes'),
        CASE t."tier" WHEN 'STUDIO' THEN 536870912000 WHEN 'PRO' THEN 53687091200 ELSE 1073741824 END) AS "settingLimit"
    FROM "User" us
    LEFT JOIN "Subscription" s ON s."userId" = us."id"
    CROSS JOIN LATERAL (SELECT COALESCE(s."planTier", 'FREE') AS "tier") t
  ) x
) p
WHERE p."id" = u."id"
AND (
  SELECT l."metadata"->>'newLimitBytes' FROM "AdminActivityLog" l
  WHERE l."action" = 'INCREASED_STORAGE_LIMIT' AND l."targetId" = u."id"
  ORDER BY l."createdAt" DESC LIMIT 1
) = u."storageLimit"::text
AND u."storageLimit" <> p."settingLimit"
AND NOT EXISTS (
  SELECT 1 FROM "StripePlan" sp
  WHERE sp."isActive" AND sp."tier" = p."tier" AND sp."storageBytes" = u."storageLimit"
);
