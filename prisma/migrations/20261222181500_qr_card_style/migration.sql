-- AlterTable
ALTER TABLE "SharedLink" ADD COLUMN     "qrCardBgBlur" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "qrCardBgColor" TEXT,
ADD COLUMN     "qrCardBgOpacity" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "qrCardBgS3Key" TEXT,
ADD COLUMN     "qrCardOrientation" TEXT NOT NULL DEFAULT 'landscape';
