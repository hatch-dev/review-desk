-- CreateTable
-- One Google Search Console connection per SEO project. Tokens are stored
-- encrypted (lib/googleCrypto.js). property_url holds the selected,
-- access-validated Search Console property (URL-prefix or sc-domain:).
CREATE TABLE "seo_search_console_connections" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "google_account_id" TEXT,
    "google_account_email" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "refresh_token_enc" TEXT,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "granted_scopes" TEXT,
    "connection_status" TEXT NOT NULL DEFAULT 'connected',
    "property_url" TEXT,
    "property_type" TEXT,
    "property_permission_level" TEXT,
    "property_selected_at" TIMESTAMP(3),
    "last_error" TEXT,
    "connected_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_search_console_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- Short-lived, single-use hand-off from the unauthenticated OAuth callback
-- to the authenticated finalize request. Only a SHA-256 hash of the grant id
-- is stored.
CREATE TABLE "seo_search_console_oauth_grants" (
    "id" SERIAL NOT NULL,
    "token_hash" TEXT NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "google_account_id" TEXT,
    "google_account_email" TEXT,
    "access_token_enc" TEXT NOT NULL,
    "refresh_token_enc" TEXT,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "granted_scopes" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_search_console_oauth_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seo_search_console_connections_seo_project_id_key" ON "seo_search_console_connections"("seo_project_id");

-- CreateIndex
CREATE UNIQUE INDEX "seo_search_console_oauth_grants_token_hash_key" ON "seo_search_console_oauth_grants"("token_hash");

-- CreateIndex
CREATE INDEX "seo_search_console_oauth_grants_expires_at_idx" ON "seo_search_console_oauth_grants"("expires_at");

-- CreateIndex
CREATE INDEX "seo_search_console_oauth_grants_seo_project_id_idx" ON "seo_search_console_oauth_grants"("seo_project_id");

-- AddForeignKey
ALTER TABLE "seo_search_console_connections" ADD CONSTRAINT "seo_search_console_connections_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_search_console_connections" ADD CONSTRAINT "seo_search_console_connections_connected_by_fkey" FOREIGN KEY ("connected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_search_console_oauth_grants" ADD CONSTRAINT "seo_search_console_oauth_grants_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_search_console_oauth_grants" ADD CONSTRAINT "seo_search_console_oauth_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
