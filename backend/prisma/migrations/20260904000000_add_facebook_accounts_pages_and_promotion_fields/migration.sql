-- CreateTable
-- One "Connect Facebook" login for a client, obtained via Meta's Facebook
-- Login for Business OAuth flow. Mirrors linkedin_accounts.
CREATE TABLE "facebook_accounts" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "fb_user_id" TEXT NOT NULL,
    "fb_user_name" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "facebook_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "facebook_accounts_client_id_idx" ON "facebook_accounts"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "facebook_accounts_client_id_fb_user_id_key" ON "facebook_accounts"("client_id", "fb_user_id");

-- AddForeignKey
ALTER TABLE "facebook_accounts" ADD CONSTRAINT "facebook_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facebook_accounts" ADD CONSTRAINT "facebook_accounts_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
-- A Facebook Page the connected login can publish to. Synced from Meta's
-- /me/accounts. Mirrors linkedin_pages.
CREATE TABLE "facebook_pages" (
    "id" SERIAL NOT NULL,
    "facebook_account_id" INTEGER NOT NULL,
    "page_id" TEXT NOT NULL,
    "page_name" TEXT NOT NULL,
    "category" TEXT,
    "picture_url" TEXT,
    "page_access_token_enc" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "facebook_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "facebook_pages_facebook_account_id_idx" ON "facebook_pages"("facebook_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "facebook_pages_facebook_account_id_page_id_key" ON "facebook_pages"("facebook_account_id", "page_id");

-- AddForeignKey
ALTER TABLE "facebook_pages" ADD CONSTRAINT "facebook_pages_facebook_account_id_fkey" FOREIGN KEY ("facebook_account_id") REFERENCES "facebook_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
-- Selected Facebook Page + result of the last Facebook publish attempt for
-- a promotion. facebook_page_id deliberately has NO foreign key — same as
-- linkedin_page_urn — since a Page's page_id is only unique per connected
-- account, not globally; it's resolved manually by lib/facebookPublish.js.
ALTER TABLE "promotions" ADD COLUMN "facebook_page_id" TEXT;
ALTER TABLE "promotions" ADD COLUMN "facebook_post_id" TEXT;
ALTER TABLE "promotions" ADD COLUMN "facebook_post_status" TEXT;
ALTER TABLE "promotions" ADD COLUMN "facebook_posted_at" TIMESTAMP(3);
