-- Google Search Console: client website authorizations.
-- seo_google_accounts now holds, besides the one office account
-- (client_id NULL), authorizations given by a client's website owner
-- (client_id set) that are only used for that client's SEO projects.
-- Each project's property row records which authorization it uses.
-- Additive only: no data is removed; existing properties keep working.

ALTER TABLE "seo_google_accounts" ADD COLUMN IF NOT EXISTS "client_id" INTEGER;

-- One Google account may now authorize several clients' websites.
DROP INDEX IF EXISTS "seo_google_accounts_google_account_id_key";
CREATE INDEX IF NOT EXISTS "seo_google_accounts_google_account_id_idx" ON "seo_google_accounts"("google_account_id");
CREATE INDEX IF NOT EXISTS "seo_google_accounts_client_id_idx" ON "seo_google_accounts"("client_id");

DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_google_accounts" ADD CONSTRAINT "seo_google_accounts_client_id_fkey"
      FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

ALTER TABLE "seo_search_console_connections" ADD COLUMN IF NOT EXISTS "google_account_ref_id" INTEGER;
CREATE INDEX IF NOT EXISTS "seo_search_console_connections_google_account_ref_id_idx" ON "seo_search_console_connections"("google_account_ref_id");

DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_search_console_connections" ADD CONSTRAINT "seo_search_console_connections_google_account_ref_id_fkey"
      FOREIGN KEY ("google_account_ref_id") REFERENCES "seo_google_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- Existing project properties were resolved with the office account.
UPDATE "seo_search_console_connections" c
SET "google_account_ref_id" = a."id"
FROM (SELECT "id" FROM "seo_google_accounts" WHERE "client_id" IS NULL ORDER BY "updated_at" DESC LIMIT 1) a
WHERE c."google_account_ref_id" IS NULL AND c."property_url" IS NOT NULL;
