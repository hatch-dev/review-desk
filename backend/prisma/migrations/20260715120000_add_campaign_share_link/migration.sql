-- AlterTable: campaigns get a public share token + enabled flag
ALTER TABLE "campaigns" ADD COLUMN     "share_token" TEXT,
ADD COLUMN     "share_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_share_token_key" ON "campaigns"("share_token");
