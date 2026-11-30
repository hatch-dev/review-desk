-- AlterTable: promotions gain a toggle for whether the "Feedback" box shows
-- on this promotion's own standalone public (no-login) share link.
-- Independent of the campaign-level "feedback_enabled" toggle added earlier.
-- Defaults to true so existing promotions keep today's behavior.
ALTER TABLE "promotions" ADD COLUMN "feedback_enabled" BOOLEAN NOT NULL DEFAULT true;
