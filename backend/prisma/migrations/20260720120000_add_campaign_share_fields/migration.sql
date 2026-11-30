-- AlterTable: campaigns gain a public, view-only share link.
-- share_token is the unguessable id used in /share/campaign/:shareToken,
-- share_enabled toggles whether that link currently works.
ALTER TABLE "campaigns" ADD COLUMN "share_token" TEXT;
ALTER TABLE "campaigns" ADD COLUMN "share_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex: share_token must be unique so the public route can look up
-- exactly one campaign by token.
CREATE UNIQUE INDEX "campaigns_share_token_key" ON "campaigns"("share_token");
