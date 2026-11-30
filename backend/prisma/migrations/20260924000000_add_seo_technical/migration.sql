-- CreateTable: seo_technical_crawls
CREATE TABLE "seo_technical_crawls" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "start_url" TEXT NOT NULL,
    "primary_url" TEXT,
    "max_pages" INTEGER NOT NULL,
    "urls_discovered" INTEGER NOT NULL DEFAULT 0,
    "urls_fetched" INTEGER NOT NULL DEFAULT 0,
    "urls_saved" INTEGER NOT NULL DEFAULT 0,
    "pages_crawlable" INTEGER,
    "pages_indexable" INTEGER,
    "redirects" INTEGER,
    "broken_urls" INTEGER,
    "server_errors" INTEGER,
    "failed_urls" INTEGER,
    "blocked_urls" INTEGER,
    "non_html_skipped" INTEGER,
    "issues_found" INTEGER,
    "limit_reached" BOOLEAN NOT NULL DEFAULT false,
    "error_message" TEXT,
    "started_by_id" INTEGER,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_technical_crawls_pkey" PRIMARY KEY ("id")
);

-- CreateTable: seo_technical_urls
CREATE TABLE "seo_technical_urls" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "last_crawl_id" INTEGER,
    "url" TEXT NOT NULL,
    "url_type" TEXT NOT NULL,
    "status_class" TEXT NOT NULL,
    "http_status" INTEGER,
    "final_status" INTEGER,
    "final_url" TEXT,
    "is_redirect" BOOLEAN NOT NULL DEFAULT false,
    "redirect_chain" JSONB,
    "redirect_hops" INTEGER NOT NULL DEFAULT 0,
    "fetch_error" TEXT,
    "fetch_error_code" TEXT,
    "content_type" TEXT,
    "response_time_ms" INTEGER,
    "depth" INTEGER,
    "path_depth" INTEGER NOT NULL DEFAULT 0,
    "has_html" BOOLEAN NOT NULL DEFAULT false,
    "page_too_large" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "x_robots_tag" TEXT,
    "robots_metas" JSONB,
    "robots_directives" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "noindex" BOOLEAN NOT NULL DEFAULT false,
    "nofollow" BOOLEAN NOT NULL DEFAULT false,
    "canonical_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "canonical_status" TEXT,
    "crawlability" TEXT NOT NULL,
    "indexability" TEXT NOT NULL,
    "indexability_reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "content_hash" TEXT,
    "internal_links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "raw_internal_links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "inlink_count" INTEGER NOT NULL DEFAULT 0,
    "inlink_samples" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "url_variants" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fragment_links" INTEGER NOT NULL DEFAULT 0,
    "issue_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "issue_count" INTEGER NOT NULL DEFAULT 0,
    "top_severity" TEXT,
    "in_latest_crawl" BOOLEAN NOT NULL DEFAULT true,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_crawled_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_technical_urls_pkey" PRIMARY KEY ("id")
);

-- CreateTable: seo_technical_issues
CREATE TABLE "seo_technical_issues" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "url_id" INTEGER NOT NULL,
    "crawl_id" INTEGER,
    "code" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_technical_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_technical_crawls_seo_project_id_started_at_idx" ON "seo_technical_crawls"("seo_project_id", "started_at");
CREATE UNIQUE INDEX "seo_technical_urls_seo_project_id_url_key" ON "seo_technical_urls"("seo_project_id", "url");
CREATE INDEX "seo_technical_urls_seo_project_id_in_latest_crawl_url_type_idx" ON "seo_technical_urls"("seo_project_id", "in_latest_crawl", "url_type");
CREATE INDEX "seo_technical_issues_seo_project_id_severity_idx" ON "seo_technical_issues"("seo_project_id", "severity");
CREATE INDEX "seo_technical_issues_seo_project_id_category_idx" ON "seo_technical_issues"("seo_project_id", "category");
CREATE INDEX "seo_technical_issues_url_id_idx" ON "seo_technical_issues"("url_id");

-- AddForeignKey
ALTER TABLE "seo_technical_crawls" ADD CONSTRAINT "seo_technical_crawls_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_urls" ADD CONSTRAINT "seo_technical_urls_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_urls" ADD CONSTRAINT "seo_technical_urls_last_crawl_id_fkey" FOREIGN KEY ("last_crawl_id") REFERENCES "seo_technical_crawls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "seo_technical_issues" ADD CONSTRAINT "seo_technical_issues_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_issues" ADD CONSTRAINT "seo_technical_issues_url_id_fkey" FOREIGN KEY ("url_id") REFERENCES "seo_technical_urls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_technical_issues" ADD CONSTRAINT "seo_technical_issues_crawl_id_fkey" FOREIGN KEY ("crawl_id") REFERENCES "seo_technical_crawls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
