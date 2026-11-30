-- Adds one caption column per social platform to each creative version, so
-- Facebook / Instagram / X (Twitter) / LinkedIn can each carry their own
-- post text instead of sharing one generic "content" field.
ALTER TABLE "versions" ADD COLUMN "caption_facebook" TEXT;
ALTER TABLE "versions" ADD COLUMN "caption_instagram" TEXT;
ALTER TABLE "versions" ADD COLUMN "caption_twitter" TEXT;
ALTER TABLE "versions" ADD COLUMN "caption_linkedin" TEXT;

-- Backfill: the old single "caption" was always shown inside a
-- LinkedIn-styled preview, so carry it forward as the LinkedIn caption —
-- existing content stays visible, nothing is lost.
UPDATE "versions" SET "caption_linkedin" = "caption" WHERE "caption" IS NOT NULL AND "caption" <> '';
