-- CreateTable: seo_content_crawls
CREATE TABLE "seo_content_crawls" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "start_url" TEXT NOT NULL,
    "max_pages" INTEGER NOT NULL,
    "pages_discovered" INTEGER NOT NULL DEFAULT 0,
    "pages_crawled" INTEGER NOT NULL DEFAULT 0,
    "pages_saved" INTEGER NOT NULL DEFAULT 0,
    "pages_failed" INTEGER NOT NULL DEFAULT 0,
    "limit_reached" BOOLEAN NOT NULL DEFAULT false,
    "skipped_robots" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "started_by_id" INTEGER,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_content_crawls_pkey" PRIMARY KEY ("id")
);

-- CreateTable: seo_content_pages
CREATE TABLE "seo_content_pages" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "last_crawl_id" INTEGER,
    "url" TEXT NOT NULL,
    "final_url" TEXT,
    "http_status" INTEGER,
    "content_type" TEXT,
    "is_html" BOOLEAN NOT NULL DEFAULT true,
    "is_redirect" BOOLEAN NOT NULL DEFAULT false,
    "redirect_chain" JSONB,
    "fetch_error" TEXT,
    "response_time_ms" INTEGER,
    "depth" INTEGER,
    "has_extraction" BOOLEAN NOT NULL DEFAULT false,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "meta_description" TEXT,
    "meta_robots" TEXT,
    "canonical_url" TEXT,
    "h1" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "h2" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "h3" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "main_content" TEXT,
    "content_source" TEXT,
    "word_count" INTEGER,
    "content_hash" TEXT,
    "simhash" TEXT,
    "internal_links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "external_links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "internal_link_count" INTEGER NOT NULL DEFAULT 0,
    "external_link_count" INTEGER NOT NULL DEFAULT 0,
    "broken_internal_links" JSONB,
    "image_count" INTEGER,
    "images_missing_alt" INTEGER,
    "score" INTEGER,
    "issues" JSONB,
    "issue_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "issue_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Not Reviewed',
    "in_latest_crawl" BOOLEAN NOT NULL DEFAULT true,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_crawled_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_content_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable: seo_content_page_snapshots
CREATE TABLE "seo_content_page_snapshots" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "page_id" INTEGER NOT NULL,
    "crawl_id" INTEGER,
    "http_status" INTEGER,
    "title" TEXT,
    "meta_description" TEXT,
    "h1" TEXT,
    "word_count" INTEGER,
    "score" INTEGER,
    "issue_count" INTEGER NOT NULL DEFAULT 0,
    "issue_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "content_hash" TEXT,
    "crawled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_content_page_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_content_crawls_seo_project_id_started_at_idx" ON "seo_content_crawls"("seo_project_id", "started_at");
CREATE UNIQUE INDEX "seo_content_pages_seo_project_id_url_key" ON "seo_content_pages"("seo_project_id", "url");
CREATE INDEX "seo_content_pages_seo_project_id_in_latest_crawl_idx" ON "seo_content_pages"("seo_project_id", "in_latest_crawl");
CREATE INDEX "seo_content_page_snapshots_page_id_crawled_at_idx" ON "seo_content_page_snapshots"("page_id", "crawled_at");
CREATE INDEX "seo_content_page_snapshots_seo_project_id_idx" ON "seo_content_page_snapshots"("seo_project_id");

-- AddForeignKey
ALTER TABLE "seo_content_crawls" ADD CONSTRAINT "seo_content_crawls_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_content_pages" ADD CONSTRAINT "seo_content_pages_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_content_pages" ADD CONSTRAINT "seo_content_pages_last_crawl_id_fkey" FOREIGN KEY ("last_crawl_id") REFERENCES "seo_content_crawls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "seo_content_page_snapshots" ADD CONSTRAINT "seo_content_page_snapshots_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_content_page_snapshots" ADD CONSTRAINT "seo_content_page_snapshots_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "seo_content_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seo_content_page_snapshots" ADD CONSTRAINT "seo_content_page_snapshots_crawl_id_fkey" FOREIGN KEY ("crawl_id") REFERENCES "seo_content_crawls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
