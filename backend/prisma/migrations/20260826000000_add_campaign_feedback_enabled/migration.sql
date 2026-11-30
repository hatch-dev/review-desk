-- AlterTable: campaigns gain a toggle for whether the "Feedback" box shows
-- on each promotion when viewed via the campaign's public (no-login) share
-- link. Defaults to true so existing campaigns keep today's behavior.
ALTER TABLE "campaigns" ADD COLUMN "feedback_enabled" BOOLEAN NOT NULL DEFAULT true;
