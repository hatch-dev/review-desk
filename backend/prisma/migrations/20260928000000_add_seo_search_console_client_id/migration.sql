-- AlterTable
-- Store the owning client next to the SEO project on each Search Console
-- connection, so the selected property is saved with clientId + projectId and
-- every read can verify both.
ALTER TABLE "seo_search_console_connections" ADD COLUMN "client_id" INTEGER;

-- Backfill existing connections from their SEO project.
UPDATE "seo_search_console_connections" AS c
SET "client_id" = p."client_id"
FROM "seo_projects" AS p
WHERE p."id" = c."seo_project_id";

ALTER TABLE "seo_search_console_connections" ALTER COLUMN "client_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "seo_search_console_connections_client_id_idx" ON "seo_search_console_connections"("client_id");

-- AddForeignKey
ALTER TABLE "seo_search_console_connections" ADD CONSTRAINT "seo_search_console_connections_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
