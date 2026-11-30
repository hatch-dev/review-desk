-- CreateEnum
CREATE TYPE "KeywordStatus" AS ENUM ('Active', 'Paused', 'Archived');

-- CreateEnum
CREATE TYPE "BacklinkType" AS ENUM ('Dofollow', 'Nofollow');

-- CreateEnum
CREATE TYPE "BacklinkStatus" AS ENUM ('Active', 'Pending', 'Lost', 'Rejected');

-- CreateTable
CREATE TABLE "seo_keywords" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "keyword" TEXT NOT NULL,
    "target_url" TEXT,
    "search_volume" INTEGER,
    "difficulty" INTEGER,
    "current_rank" INTEGER,
    "previous_rank" INTEGER,
    "status" "KeywordStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_keywords_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_backlinks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "source_url" TEXT NOT NULL,
    "target_url" TEXT NOT NULL,
    "anchor_text" TEXT,
    "domain_authority" INTEGER,
    "link_type" "BacklinkType" NOT NULL DEFAULT 'Dofollow',
    "status" "BacklinkStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_backlinks_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_backlinks" ADD CONSTRAINT "seo_backlinks_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_backlinks" ADD CONSTRAINT "seo_backlinks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
