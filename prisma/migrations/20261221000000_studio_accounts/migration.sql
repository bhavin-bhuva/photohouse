BEGIN;

-- CreateEnum
CREATE TYPE "StudioRole" AS ENUM ('OWNER', 'MEMBER');

-- CreateTable
CREATE TABLE "Studio" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Studio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudioMember" (
    "id" TEXT NOT NULL,
    "studioId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "StudioRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioMember_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Studio" ("id") SELECT 'st_' || "id" FROM "User";
INSERT INTO "StudioMember" ("id", "studioId", "userId", "role")
  SELECT 'sm_' || "id", 'st_' || "id", "id", 'OWNER' FROM "User";
ALTER TABLE "Event" ADD COLUMN "studioId" TEXT;
UPDATE "Event" SET "studioId" = 'st_' || "userId";
ALTER TABLE "Event" ALTER COLUMN "studioId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "StudioMember_userId_key" ON "StudioMember"("userId");

-- CreateIndex
CREATE INDEX "Event_studioId_idx" ON "Event"("studioId");

-- AddForeignKey
ALTER TABLE "StudioMember" ADD CONSTRAINT "StudioMember_studioId_fkey" FOREIGN KEY ("studioId") REFERENCES "Studio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioMember" ADD CONSTRAINT "StudioMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_studioId_fkey" FOREIGN KEY ("studioId") REFERENCES "Studio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
