-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('BlogPost', 'LandingPage', 'ProductPage', 'Guide', 'Other');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('Draft', 'InReview', 'Published');

-- CreateTable
CREATE TABLE "seo_content" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content_type" "ContentType" NOT NULL DEFAULT 'BlogPost',
    "status" "ContentStatus" NOT NULL DEFAULT 'Draft',
    "target_keyword" TEXT,
    "assigned_to" TEXT,
    "word_count" INTEGER,
    "publish_date" DATE,
    "url" TEXT,
    "notes" TEXT,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_content_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_content" ADD CONSTRAINT "seo_content_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_content" ADD CONSTRAINT "seo_content_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
