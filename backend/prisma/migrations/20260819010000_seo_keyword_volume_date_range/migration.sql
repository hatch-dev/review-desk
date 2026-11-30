-- AlterTable: Avg. Monthly Searches is now stored as free text (e.g. "10 - 100",
-- "100 - 1K") instead of an integer, and carries an optional From/To date range.
ALTER TABLE "seo_keywords" ALTER COLUMN "search_volume" TYPE TEXT USING "search_volume"::TEXT;
ALTER TABLE "seo_keywords" ADD COLUMN "search_volume_from_date" DATE;
ALTER TABLE "seo_keywords" ADD COLUMN "search_volume_to_date" DATE;
