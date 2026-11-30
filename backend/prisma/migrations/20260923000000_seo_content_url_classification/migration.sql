-- AlterTable: crawl result counts
ALTER TABLE "seo_content_crawls" ADD COLUMN "pages_content" INTEGER;
ALTER TABLE "seo_content_crawls" ADD COLUMN "pages_redirect" INTEGER;
ALTER TABLE "seo_content_crawls" ADD COLUMN "pages_error" INTEGER;
ALTER TABLE "seo_content_crawls" ADD COLUMN "pages_non_html" INTEGER;

-- AlterTable: URL classification
ALTER TABLE "seo_content_pages" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'content';
ALTER TABLE "seo_content_pages" ADD COLUMN "final_status" INTEGER;
ALTER TABLE "seo_content_pages" ADD COLUMN "error_reason" TEXT;
ALTER TABLE "seo_content_page_snapshots" ADD COLUMN "kind" TEXT;

-- Backfill kind for existing rows
UPDATE "seo_content_pages" SET "final_status" = "http_status";

UPDATE "seo_content_pages" SET
  "kind" = CASE
    WHEN "is_redirect" AND "http_status" IS NOT NULL AND "http_status" < 400 THEN 'redirect'
    WHEN NOT "is_redirect" AND "http_status" = 200 AND "is_html" AND "has_extraction" THEN 'content'
    ELSE 'error'
  END;

UPDATE "seo_content_pages" SET
  "http_status" = COALESCE(("redirect_chain"->0->>'status')::INTEGER, "http_status")
WHERE "is_redirect" AND jsonb_typeof("redirect_chain") = 'array';

UPDATE "seo_content_pages" SET
  "error_reason" = CASE
    WHEN "is_redirect" AND "final_status" IS NULL THEN 'Redirect failed: ' || COALESCE("fetch_error", 'no response')
    WHEN "is_redirect" THEN 'Redirect ends in HTTP ' || "final_status"
    WHEN "fetch_error" IS NOT NULL THEN "fetch_error"
    WHEN "final_status" >= 400 THEN 'HTTP ' || "final_status"
    WHEN "final_status" = 200 THEN 'No readable HTML content'
    ELSE 'Unexpected HTTP ' || COALESCE("final_status"::TEXT, 'response')
  END
WHERE "kind" = 'error';

-- Audits apply to content only
UPDATE "seo_content_pages" SET
  "issues" = '[]'::JSONB,
  "issue_codes" = ARRAY[]::TEXT[],
  "issue_count" = 0,
  "score" = NULL,
  "broken_internal_links" = NULL
WHERE "kind" <> 'content';

UPDATE "seo_content_pages" SET
  "issues" = COALESCE((
    SELECT jsonb_agg(e ORDER BY o)
    FROM jsonb_array_elements("issues") WITH ORDINALITY AS t(e, o)
    WHERE e->>'code' NOT IN ('CRAWL_ERROR', 'HTTP_ERROR', 'REDIRECT', 'NOT_HTML')
  ), '[]'::JSONB)
WHERE "kind" = 'content' AND jsonb_typeof("issues") = 'array';

UPDATE "seo_content_pages" SET
  "issue_codes" = ARRAY(
    SELECT c FROM unnest("issue_codes") AS c
    WHERE c NOT IN ('CRAWL_ERROR', 'HTTP_ERROR', 'REDIRECT', 'NOT_HTML')
  ),
  "issue_count" = COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof("issues") = 'array' THEN "issues" END), 0)
WHERE "kind" = 'content';

-- Normalize trailing slash and fragments
ALTER TABLE "seo_content_pages" ADD COLUMN "norm_url_tmp" TEXT;

UPDATE "seo_content_pages" SET "norm_url_tmp" =
  regexp_replace(regexp_replace("url", '#.*$', ''), '^(https?://[^/]+/[^?]*?)/+(\?.*)?$', '\1\2');

UPDATE "seo_content_pages" SET "internal_links" = ARRAY(
  SELECT n FROM (
    SELECT regexp_replace(regexp_replace(x, '#.*$', ''), '^(https?://[^/]+/[^?]*?)/+(\?.*)?$', '\1\2') AS n, MIN(o) AS o
    FROM unnest("internal_links") WITH ORDINALITY AS t(x, o)
    GROUP BY 1
  ) q ORDER BY o
);
UPDATE "seo_content_pages" SET "internal_link_count" = COALESCE(array_length("internal_links", 1), 0);

-- Merge duplicate normalized URLs
CREATE TEMP TABLE "seo_content_page_dupes" AS
SELECT "id", "keeper_id" FROM (
  SELECT "id",
    FIRST_VALUE("id") OVER w AS "keeper_id",
    ROW_NUMBER() OVER w AS "rn"
  FROM "seo_content_pages"
  WINDOW w AS (
    PARTITION BY "seo_project_id", "norm_url_tmp"
    ORDER BY ("kind" = 'content') DESC, ("status" <> 'Not Reviewed') DESC,
      "in_latest_crawl" DESC, "last_crawled_at" DESC NULLS LAST, "id" ASC
  )
) ranked
WHERE "rn" > 1;

UPDATE "seo_content_page_snapshots" s SET "page_id" = d."keeper_id"
FROM "seo_content_page_dupes" d
WHERE s."page_id" = d."id";

UPDATE "seo_content_pages" p SET "first_seen_at" = LEAST(p."first_seen_at", x."first_seen_at")
FROM (
  SELECT d."keeper_id", MIN(sp."first_seen_at") AS "first_seen_at"
  FROM "seo_content_page_dupes" d
  JOIN "seo_content_pages" sp ON sp."id" = d."id"
  GROUP BY d."keeper_id"
) x
WHERE p."id" = x."keeper_id";

DELETE FROM "seo_content_pages" p USING "seo_content_page_dupes" d WHERE p."id" = d."id";

DROP TABLE "seo_content_page_dupes";

UPDATE "seo_content_pages" SET "url" = "norm_url_tmp" WHERE "url" <> "norm_url_tmp";

ALTER TABLE "seo_content_pages" DROP COLUMN "norm_url_tmp";

-- CreateIndex
CREATE INDEX "seo_content_pages_seo_project_id_kind_in_latest_crawl_idx" ON "seo_content_pages"("seo_project_id", "kind", "in_latest_crawl");
