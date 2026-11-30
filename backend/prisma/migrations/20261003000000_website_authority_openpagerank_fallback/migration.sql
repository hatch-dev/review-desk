-- Website Authority: Open PageRank fallback when Crawly is unavailable.
-- Additive only — existing Crawly rows get source = 'crawly'.
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'crawly';
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "open_page_rank" DOUBLE PRECISION;
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "opr_rank" INTEGER;
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "opr_found" BOOLEAN;
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "data_as_of" TIMESTAMP(3);
ALTER TABLE "seo_website_authority_checks" ADD COLUMN IF NOT EXISTS "fallback_reason" TEXT;
