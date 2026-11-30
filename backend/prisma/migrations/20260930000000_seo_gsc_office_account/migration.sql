-- Google Search Console: ONE shared office Google account for every SEO
-- project (authorize once, reuse the refresh token).
--
-- 1. New table seo_google_accounts holds the office account's encrypted
--    tokens (same GOOGLE_TOKEN_ENC_KEY encryption as before).
-- 2. If a project already had a working connection, the most recently
--    updated one is promoted to be the office account, so nobody has to
--    sign in again after this deploy. Encrypted values are copied as-is.
-- 3. Per-project rows keep ONLY their selected property; their token
--    columns become nullable and are cleared (tokens now live in one place).
-- No project, client or property data is deleted.

CREATE TABLE IF NOT EXISTS "seo_google_accounts" (
    "id" SERIAL NOT NULL,
    "google_account_id" TEXT,
    "google_account_email" TEXT,
    "access_token_enc" TEXT,
    "refresh_token_enc" TEXT NOT NULL,
    "access_expires_at" TIMESTAMP(3),
    "granted_scopes" TEXT,
    "connection_status" TEXT NOT NULL DEFAULT 'connected',
    "last_error" TEXT,
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_google_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "seo_google_accounts_google_account_id_key" ON "seo_google_accounts"("google_account_id");

DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_google_accounts" ADD CONSTRAINT "seo_google_accounts_connected_by_fkey"
      FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- Promote the latest working project connection (if any) to the office account.
INSERT INTO "seo_google_accounts" (
  "google_account_id", "google_account_email", "access_token_enc", "refresh_token_enc",
  "access_expires_at", "granted_scopes", "connection_status", "connected_by", "created_at", "updated_at"
)
SELECT c."google_account_id", c."google_account_email", c."access_token_enc", c."refresh_token_enc",
       c."access_expires_at", c."granted_scopes", 'connected', c."connected_by", c."created_at", CURRENT_TIMESTAMP
FROM "seo_search_console_connections" c
WHERE c."refresh_token_enc" IS NOT NULL
  AND c."connection_status" = 'connected'
  AND NOT EXISTS (SELECT 1 FROM "seo_google_accounts")
ORDER BY c."updated_at" DESC
LIMIT 1;

-- Per-project rows no longer hold tokens.
ALTER TABLE "seo_search_console_connections" ALTER COLUMN "access_token_enc" DROP NOT NULL;
ALTER TABLE "seo_search_console_connections" ALTER COLUMN "access_expires_at" DROP NOT NULL;
UPDATE "seo_search_console_connections"
SET "access_token_enc" = NULL, "refresh_token_enc" = NULL, "access_expires_at" = NULL, "granted_scopes" = NULL;
