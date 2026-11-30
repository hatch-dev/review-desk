-- AlterTable: promotions gain a public, view-only share link — same idea as
-- the existing campaign share link, but scoped to a single promotion so an
-- admin can share just one creative instead of the whole campaign.
ALTER TABLE "promotions" ADD COLUMN "share_token" TEXT;
ALTER TABLE "promotions" ADD COLUMN "share_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "promotions_share_token_key" ON "promotions"("share_token");
