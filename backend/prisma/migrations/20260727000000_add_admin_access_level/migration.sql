-- CreateEnum
CREATE TYPE "AdminAccessLevel" AS ENUM ('ContentManager', 'Editor', 'SEOManager', 'MarketingManager', 'Developer');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "access_level" "AdminAccessLevel";
