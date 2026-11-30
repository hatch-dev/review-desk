-- CreateTable
-- One "Connect LinkedIn" login for a client — stores the OAuth tokens used
-- to act on that member's behalf.
CREATE TABLE "linkedin_accounts" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "member_urn" TEXT NOT NULL,
    "member_name" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "refresh_token_enc" TEXT,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "refresh_expires_at" TIMESTAMP(3),
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "linkedin_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- A Company Page the connected LinkedIn login is authorized to post to.
CREATE TABLE "linkedin_pages" (
    "id" SERIAL NOT NULL,
    "linkedin_account_id" INTEGER NOT NULL,
    "organization_urn" TEXT NOT NULL,
    "page_name" TEXT NOT NULL,
    "logo_url" TEXT,
    "role" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "linkedin_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "linkedin_accounts_client_id_idx" ON "linkedin_accounts"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "linkedin_accounts_client_id_member_urn_key" ON "linkedin_accounts"("client_id", "member_urn");

-- CreateIndex
CREATE INDEX "linkedin_pages_linkedin_account_id_idx" ON "linkedin_pages"("linkedin_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "linkedin_pages_linkedin_account_id_organization_urn_key" ON "linkedin_pages"("linkedin_account_id", "organization_urn");

-- AddForeignKey
ALTER TABLE "linkedin_accounts" ADD CONSTRAINT "linkedin_accounts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linkedin_accounts" ADD CONSTRAINT "linkedin_accounts_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linkedin_pages" ADD CONSTRAINT "linkedin_pages_linkedin_account_id_fkey" FOREIGN KEY ("linkedin_account_id") REFERENCES "linkedin_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;