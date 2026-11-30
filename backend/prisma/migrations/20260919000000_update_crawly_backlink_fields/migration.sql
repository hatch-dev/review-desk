-- Match real Crawly response fields
ALTER TABLE "seo_backlink_snapshots" DROP COLUMN IF EXISTS "authority_score";
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "listed_referring_domains" INTEGER;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "returned_domains" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "harmonic_rank" INTEGER;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "pagerank_rank" INTEGER;
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "host_count" INTEGER;

-- Crawly domain_rating is a label
ALTER TABLE "seo_backlinks" ALTER COLUMN "domain_rating" TYPE TEXT USING "domain_rating"::TEXT;
