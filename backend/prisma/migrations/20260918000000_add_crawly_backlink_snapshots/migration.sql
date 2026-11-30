-- CreateTable: seo_backlink_snapshots
CREATE TABLE IF NOT EXISTS "seo_backlink_snapshots" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "domain" TEXT NOT NULL,
    "website_url" TEXT NOT NULL,
    "total_backlinks" INTEGER,
    "total_referring_domains" INTEGER,
    "authority_score" DOUBLE PRECISION,
    "raw_response" JSONB,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_backlink_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "seo_backlink_snapshots_seo_project_id_fetched_at_idx"
  ON "seo_backlink_snapshots"("seo_project_id", "fetched_at");

ALTER TABLE "seo_backlink_snapshots" DROP CONSTRAINT IF EXISTS "seo_backlink_snapshots_seo_project_id_fkey";
ALTER TABLE "seo_backlink_snapshots"
  ADD CONSTRAINT "seo_backlink_snapshots_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Legacy rows were not from Crawly
DELETE FROM "seo_backlinks";

ALTER TABLE "seo_backlinks" DROP COLUMN IF EXISTS "source_url";
ALTER TABLE "seo_backlinks" DROP COLUMN IF EXISTS "target_url";
ALTER TABLE "seo_backlinks" DROP COLUMN IF EXISTS "anchor_text";
ALTER TABLE "seo_backlinks" DROP COLUMN IF EXISTS "domain_authority";

ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "snapshot_id" INTEGER NOT NULL;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "source_domain" TEXT NOT NULL;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "link_count" INTEGER;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "domain_rating" DOUBLE PRECISION;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "pagerank_rank" INTEGER;

CREATE INDEX IF NOT EXISTS "seo_backlinks_seo_project_id_idx" ON "seo_backlinks"("seo_project_id");
CREATE INDEX IF NOT EXISTS "seo_backlinks_snapshot_id_idx" ON "seo_backlinks"("snapshot_id");

ALTER TABLE "seo_backlinks" DROP CONSTRAINT IF EXISTS "seo_backlinks_snapshot_id_fkey";
ALTER TABLE "seo_backlinks"
  ADD CONSTRAINT "seo_backlinks_snapshot_id_fkey"
  FOREIGN KEY ("snapshot_id") REFERENCES "seo_backlink_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
