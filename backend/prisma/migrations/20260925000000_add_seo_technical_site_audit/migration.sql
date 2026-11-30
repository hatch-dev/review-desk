-- AlterTable: seo_technical_urls
ALTER TABLE "seo_technical_urls" ADD COLUMN "canonical_raw" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "seo_technical_urls" ADD COLUMN "canonical_target" TEXT;
ALTER TABLE "seo_technical_urls" ADD COLUMN "canonical_target_state" TEXT;

-- CreateTable: seo_technical_site_audits
CREATE TABLE "seo_technical_site_audits" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "crawl_id" INTEGER,
    "site_url" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "robots_url" TEXT,
    "robots_state" TEXT NOT NULL DEFAULT 'unknown',
    "robots_http_status" INTEGER,
    "robots_final_url" TEXT,
    "robots_error" TEXT,
    "robots_content" TEXT,
    "robots_groups" JSONB,
    "robots_agent_summaries" JSONB,
    "robots_sitemaps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "robots_rule_count" INTEGER NOT NULL DEFAULT 0,
    "robots_blocked_count" INTEGER NOT NULL DEFAULT 0,
    "robots_checked_count" INTEGER NOT NULL DEFAULT 0,
    "robots_blocked_urls" JSONB,
    "robots_google_blocked" BOOLEAN NOT NULL DEFAULT false,
    "robots_issues" JSONB,
    "sitemap_state" TEXT NOT NULL DEFAULT 'unknown',
    "sitemap_files" JSONB,
    "sitemap_file_count" INTEGER NOT NULL DEFAULT 0,
    "sitemap_ok_file_count" INTEGER NOT NULL DEFAULT 0,
    "sitemap_index_count" INTEGER NOT NULL DEFAULT 0,
    "sitemap_declared_count" INTEGER NOT NULL DEFAULT 0,
    "sitemap_total_urls" INTEGER NOT NULL DEFAULT 0,
    "sitemap_unique_urls" INTEGER NOT NULL DEFAULT 0,
    "sitemap_duplicates" INTEGER NOT NULL DEFAULT 0,
    "sitemap_invalid" INTEGER NOT NULL DEFAULT 0,
    "sitemap_offsite" INTEGER NOT NULL DEFAULT 0,
    "sitemap_broken" INTEGER NOT NULL DEFAULT 0,
    "sitemap_server_errors" INTEGER NOT NULL DEFAULT 0,
    "sitemap_redirects" INTEGER NOT NULL DEFAULT 0,
    "sitemap_blocked" INTEGER NOT NULL DEFAULT 0,
    "sitemap_noindex" INTEGER NOT NULL DEFAULT 0,
    "sitemap_failed" INTEGER NOT NULL DEFAULT 0,
    "sitemap_ok" INTEGER NOT NULL DEFAULT 0,
    "sitemap_not_crawled" INTEGER NOT NULL DEFAULT 0,
    "sitemap_unchecked" INTEGER NOT NULL DEFAULT 0,
    "sitemap_in_crawl" INTEGER NOT NULL DEFAULT 0,
    "sitemap_probed_count" INTEGER NOT NULL DEFAULT 0,
    "crawled_not_in_sitemap" INTEGER NOT NULL DEFAULT 0,
    "missing_from_sitemap" JSONB,
    "sitemap_issues" JSONB,
    "canonical_counts" JSONB,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_technical_site_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable: seo_technical_sitemap_urls
CREATE TABLE "seo_technical_sitemap_urls" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "audit_id" INTEGER NOT NULL,
    "sitemap_url" TEXT NOT NULL,
    "loc" TEXT NOT NULL,
    "normalized_url" TEXT,
    "state" TEXT NOT NULL,
    "http_status" INTEGER,
    "final_url" TEXT,
    "detail" TEXT,
    "in_crawl" BOOLEAN NOT NULL DEFAULT false,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "lastmod" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_technical_sitemap_urls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seo_technical_site_audits_seo_project_id_key" ON "seo_technical_site_audits"("seo_project_id");
CREATE INDEX "seo_technical_sitemap_urls_seo_project_id_state_idx" ON "seo_technical_sitemap_urls"("seo_project_id", "state");
CREATE INDEX "seo_technical_sitemap_urls_audit_id_idx" ON "seo_technical_sitemap_urls"("audit_id");

-- AddForeignKey
ALTER TABLE "seo_technical_site_audits" ADD CONSTRAINT "seo_technical_site_audits_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_site_audits" ADD CONSTRAINT "seo_technical_site_audits_crawl_id_fkey" FOREIGN KEY ("crawl_id") REFERENCES "seo_technical_crawls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "seo_technical_sitemap_urls" ADD CONSTRAINT "seo_technical_sitemap_urls_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_sitemap_urls" ADD CONSTRAINT "seo_technical_sitemap_urls_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "seo_technical_site_audits"("id") ON DELETE CASCADE ON UPDATE CASCADE;