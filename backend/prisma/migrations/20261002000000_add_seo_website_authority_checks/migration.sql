-- Website Authority (Crawly domain-authority + spam-score), project-scoped.
--
-- WHY A NEW TABLE: the old "seo_website_authority" table (da / pa /
-- spam_score) was moved to the "seo_legacy" schema by
-- 20260913000000_archive_legacy_seo_tables, and Prisma no longer maps it.
-- seo_backlink_snapshots has no spam fields and is the Backlinks page's own
-- history (its latest row drives new/lost comparisons), so authority checks
-- can't be stored there without breaking Backlinks.
--
-- One row per successful check (history kept). Always keyed by
-- seo_project_id; missing Crawly metrics stay NULL, never 0.

CREATE TABLE IF NOT EXISTS "seo_website_authority_checks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "domain" TEXT NOT NULL,
    "website_url" TEXT NOT NULL,
    "authority_score" DOUBLE PRECISION,
    "authority_score_source" TEXT,
    "referring_domains" INTEGER,
    "total_backlinks" INTEGER,
    "harmonic_rank" INTEGER,
    "pagerank_rank" INTEGER,
    "host_count" INTEGER,
    "spam_score" DOUBLE PRECISION,
    "spam_risk" TEXT,
    "spam_status" TEXT NOT NULL DEFAULT 'ok',
    "spam_error" TEXT,
    "raw_authority_response" JSONB,
    "raw_spam_response" JSONB,
    "created_by" INTEGER,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_website_authority_checks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "seo_wa_checks_project_domain_checked_idx"
  ON "seo_website_authority_checks"("seo_project_id", "domain", "checked_at");

ALTER TABLE "seo_website_authority_checks" DROP CONSTRAINT IF EXISTS "seo_website_authority_checks_seo_project_id_fkey";
ALTER TABLE "seo_website_authority_checks"
  ADD CONSTRAINT "seo_website_authority_checks_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
