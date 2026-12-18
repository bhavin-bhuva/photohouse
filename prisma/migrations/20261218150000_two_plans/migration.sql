-- Runs while the old plan names still exist: every step below reads them.

-- 1. Existing Pro and Studio users keep the storage limit they have today.
UPDATE "User" u
SET "storageLimitOverride" = COALESCE(u."storageLimitOverride", u."storageLimit"),
    "storageLimit" = 10737418240 -- 10 GB, the Pay-as-you-go limit
FROM "Subscription" s
WHERE s."userId" = u."id" AND s."planTier" IN ('PRO', 'STUDIO');

-- 2. Free downloads have no watermark today: keep it so until the user turns it on.
ALTER TABLE "StudioProfile" ALTER COLUMN "watermarkEnabled" SET DEFAULT false;
UPDATE "StudioProfile" p
SET "watermarkEnabled" = false
WHERE NOT EXISTS (
  SELECT 1 FROM "Subscription" s WHERE s."userId" = p."userId" AND s."planTier" IN ('PRO', 'STUDIO')
);

-- 3. Remove the old plan settings. Pay-as-you-go starts from the code defaults: 10 GB, no event limit.
DELETE FROM "PlatformSettings" WHERE "key" IN (
  'plan_storage_pro_bytes', 'plan_storage_studio_bytes', 'max_events_pro',
  'face_indexing_free', 'face_indexing_pro', 'face_indexing_studio',
  'face_search_free', 'face_search_pro', 'face_search_studio',
  'face_max_searches_free', 'face_max_searches_pro', 'face_max_searches_studio'
);

-- 4. Old Stripe plans are no longer sold. Limits now live only in PlatformSettings.
UPDATE "StripePlan" SET "isActive" = false WHERE "tier" IN ('PRO', 'STUDIO');
ALTER TABLE "StripePlan" DROP COLUMN "storageBytes", DROP COLUMN "maxEvents";

-- 5. Two plan names.
CREATE TYPE "PlanTier_new" AS ENUM ('FREE', 'PAY_AS_YOU_GO');
ALTER TABLE "Subscription" ALTER COLUMN "planTier" DROP DEFAULT;
ALTER TABLE "Subscription" ALTER COLUMN "planTier" TYPE "PlanTier_new"
  USING (CASE "planTier"::text WHEN 'FREE' THEN 'FREE' ELSE 'PAY_AS_YOU_GO' END)::"PlanTier_new";
ALTER TABLE "StripePlan" ALTER COLUMN "tier" TYPE "PlanTier_new"
  USING (CASE "tier"::text WHEN 'FREE' THEN 'FREE' ELSE 'PAY_AS_YOU_GO' END)::"PlanTier_new";
DROP TYPE "PlanTier";
ALTER TYPE "PlanTier_new" RENAME TO "PlanTier";
ALTER TABLE "Subscription" ALTER COLUMN "planTier" SET DEFAULT 'FREE';
