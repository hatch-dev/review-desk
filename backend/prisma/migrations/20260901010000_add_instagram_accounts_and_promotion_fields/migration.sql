-- CreateTable
-- One connected Instagram Business/Creator account for a client, obtained
-- via Meta's Instagram Business Login. Mirrors linkedin_accounts.
CREATE TABLE "instagram_accounts" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "ig_user_id" TEXT NOT NULL,
    "username" TEXT,
    "account_name" TEXT,
    "profile_picture_url" TEXT,
    "account_type" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "token_expires_at" TIMESTAMP(3) NOT NULL,
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "instagram_accounts_client_id_idx" ON "instagram_accounts"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_accounts_client_id_ig_user_id_key" ON "instagram_accounts"("client_id", "ig_user_id");

-- AddForeignKey
ALTER TABLE "instagram_accounts" ADD CONSTRAINT "instagram_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_accounts" ADD CONSTRAINT "instagram_accounts_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
-- Result of the last Instagram publish attempt for a promotion, set only by
-- the publish flow itself (never the generic promotion update route).
ALTER TABLE "promotions" ADD COLUMN "instagram_account_id" INTEGER;
ALTER TABLE "promotions" ADD COLUMN "instagram_post_id" TEXT;
ALTER TABLE "promotions" ADD COLUMN "instagram_post_status" TEXT;
ALTER TABLE "promotions" ADD COLUMN "instagram_posted_at" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_instagram_account_id_fkey" FOREIGN KEY ("instagram_account_id") REFERENCES "instagram_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
