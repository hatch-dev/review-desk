-- for the simplified Content modal's Upload Sheet field
ALTER TABLE "seo_content" ADD COLUMN "sheet_url" TEXT;
ALTER TABLE "seo_content" ADD COLUMN "sheet_file_name" TEXT;

-- new status used by the simplified Content workflow
ALTER TYPE "ContentStatus" ADD VALUE 'Scheduled' AFTER 'Draft';
