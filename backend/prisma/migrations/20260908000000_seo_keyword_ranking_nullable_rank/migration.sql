-- AlterTable
-- rank = NULL now means "N/L" (checked on that date, not ranked). A row
-- simply not existing for a given date still means "not tracked" — this
-- migration only relaxes the NOT NULL constraint, no data is changed.
ALTER TABLE "seo_keyword_rankings" ALTER COLUMN "rank" DROP NOT NULL;
