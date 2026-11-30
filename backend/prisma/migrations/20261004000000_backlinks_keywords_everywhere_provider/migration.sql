-- Backlinks: Keywords Everywhere list + Open PageRank summary replace Crawly.
-- Additive only — existing snapshots get source = 'crawly'.
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'crawly';
ALTER TABLE "seo_backlink_snapshots" ADD COLUMN IF NOT EXISTS "warning" TEXT;
