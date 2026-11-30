-- CreateEnum
CREATE TYPE "SeoTechnicalCategory" AS ENUM ('Crawlability', 'Indexing', 'SiteSpeed', 'MobileUsability', 'Security', 'StructuredData', 'Sitemap', 'Redirects', 'DuplicateContent', 'CoreWebVitals', 'BrokenLinks', 'OnPage', 'Other');

-- CreateEnum
CREATE TYPE "SeoTechnicalPriority" AS ENUM ('Critical', 'High', 'Medium', 'Low');

-- CreateEnum
CREATE TYPE "SeoTechnicalStatus" AS ENUM ('Open', 'InProgress', 'Resolved', 'Ignored');

-- CreateTable
CREATE TABLE "seo_technical_reports" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "report_date" DATE NOT NULL,
    "issue_category" TEXT NOT NULL,
    "issue" TEXT NOT NULL,
    "issues_count" INTEGER,
    "priority" TEXT NOT NULL DEFAULT 'Medium',
    "status" TEXT NOT NULL DEFAULT 'Open',
    "description" TEXT,
    "recommendation" TEXT,
    "updated_date" DATE,
    "sheet_link" TEXT,
    "attachment_url" TEXT,
    "attachment_name" TEXT,
    "attachment_type" TEXT,
    "attachment_size" INTEGER,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_technical_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_technical_report_versions" (
    "id" SERIAL NOT NULL,
    "report_id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "report_date" DATE NOT NULL,
    "issue_category" TEXT NOT NULL,
    "issue" TEXT NOT NULL,
    "issues_count" INTEGER,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "description" TEXT,
    "recommendation" TEXT,
    "updated_date" DATE,
    "sheet_link" TEXT,
    "attachment_url" TEXT,
    "attachment_name" TEXT,
    "edited_by" INTEGER,
    "edited_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_technical_report_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_technical_report_comments" (
    "id" SERIAL NOT NULL,
    "report_id" INTEGER NOT NULL,
    "author_id" INTEGER,
    "author" TEXT NOT NULL,
    "author_role" TEXT,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_technical_report_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_technical_reports_seo_project_id_updated_at_idx" ON "seo_technical_reports"("seo_project_id", "updated_at");

-- CreateIndex
CREATE INDEX "seo_technical_reports_seo_project_id_report_date_idx" ON "seo_technical_reports"("seo_project_id", "report_date");

-- CreateIndex
CREATE INDEX "seo_technical_report_versions_report_id_version_idx" ON "seo_technical_report_versions"("report_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "seo_technical_report_versions_report_id_version_key" ON "seo_technical_report_versions"("report_id", "version");

-- CreateIndex
CREATE INDEX "seo_technical_report_comments_report_id_created_at_idx" ON "seo_technical_report_comments"("report_id", "created_at");

-- AddForeignKey
ALTER TABLE "seo_technical_reports" ADD CONSTRAINT "seo_technical_reports_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_technical_reports" ADD CONSTRAINT "seo_technical_reports_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_technical_report_versions" ADD CONSTRAINT "seo_technical_report_versions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "seo_technical_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_technical_report_comments" ADD CONSTRAINT "seo_technical_report_comments_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "seo_technical_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;