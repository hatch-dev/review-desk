-- CreateTable
-- One connected Twitter/X account for a client, obtained via X's OAuth 2.0
-- + PKCE user-context flow. Mirrors instagram_accounts — X has no
-- "Company Page" concept, so there is no twitter_pages sibling table.
CREATE TABLE "twitter_accounts" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "twitter_user_id" TEXT NOT NULL,
    "username" TEXT,
    "name" TEXT,
    "profile_image_url" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "refresh_token_enc" TEXT,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "connection_status" TEXT NOT NULL DEFAULT 'connected',
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "twitter_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "twitter_accounts_client_id_idx" ON "twitter_accounts"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "twitter_accounts_client_id_twitter_user_id_key" ON "twitter_accounts"("client_id", "twitter_user_id");

-- AddForeignKey
ALTER TABLE "twitter_accounts" ADD CONSTRAINT "twitter_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twitter_accounts" ADD CONSTRAINT "twitter_accounts_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
-- Result of the last Twitter/X publish attempt for a promotion, set only by
-- the publish flow itself (never the generic promotion update route).
ALTER TABLE "promotions" ADD COLUMN "twitter_account_id" INTEGER;
ALTER TABLE "promotions" ADD COLUMN "twitter_post_id" TEXT;
ALTER TABLE "promotions" ADD COLUMN "twitter_post_status" TEXT;
ALTER TABLE "promotions" ADD COLUMN "twitter_posted_at" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_twitter_account_id_fkey" FOREIGN KEY ("twitter_account_id") REFERENCES "twitter_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
