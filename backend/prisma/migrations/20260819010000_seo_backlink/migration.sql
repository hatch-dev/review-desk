-- Backlinks now only require the actual backlink URL (source_url).
-- Target URL is still stored/editable for anyone who wants it, but the
-- create/edit form and CSV/XLSX import no longer require it.
ALTER TABLE "seo_backlinks" ALTER COLUMN "target_url" DROP NOT NULL;
