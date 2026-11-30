-- AlterTable: promotions gain optional email-campaign fields.
-- All columns are nullable with no default, so existing rows (social and email)
-- are untouched and this migration is safe to run on a live table.
ALTER TABLE "promotions" ADD COLUMN "main_content" TEXT;
ALTER TABLE "promotions" ADD COLUMN "preview_text" TEXT;
ALTER TABLE "promotions" ADD COLUMN "sender_name" TEXT;
ALTER TABLE "promotions" ADD COLUMN "sender_email" TEXT;
ALTER TABLE "promotions" ADD COLUMN "scheduled_time" TEXT;
