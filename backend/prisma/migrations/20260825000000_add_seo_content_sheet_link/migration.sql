-- Separates the Content page's "Sheet" (an actual Google Sheet link) from
-- the "sheet_url" column, which is really just the S3 URL of an imported
-- CSV/XLSX file used to bulk-import data, not something to link out to.
ALTER TABLE "seo_content" ADD COLUMN "sheet_link" TEXT;
