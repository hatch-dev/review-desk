-- AlterTable: promotions gain a manual drag-and-drop sort position, scoped
-- to their campaign (comparing sort_order across different campaigns has no
-- meaning).
ALTER TABLE "promotions" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;

-- Backfill: give existing promotions a stable initial order within each
-- campaign, based on today's scheduled_date ordering (the order everyone
-- already sees), so nothing visually jumps until someone actually drags
-- something. Promotions with no campaign (campaign_id IS NULL) are left at
-- the default 0 — order only matters within a campaign's own list.
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY campaign_id ORDER BY scheduled_date ASC, id ASC
  ) - 1 AS rn
  FROM "promotions"
  WHERE campaign_id IS NOT NULL
)
UPDATE "promotions" p
SET sort_order = ranked.rn
FROM ranked
WHERE p.id = ranked.id;
