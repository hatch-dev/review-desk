-- Real Crawly backlinks response fields
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "authority_score" DOUBLE PRECISION;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "list_limit" INTEGER;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "list_offset" INTEGER;
