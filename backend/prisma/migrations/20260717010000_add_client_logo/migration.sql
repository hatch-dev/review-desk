-- AlterTable: clients get a logo URL, captured once at client
-- create/edit time and reused everywhere (never asked again).
ALTER TABLE "clients" ADD COLUMN "logo" TEXT;

-- AlterTable: projects keep a denormalized copy of the client's logo,
-- mirroring the existing "client" (company display name) column, so any
-- role viewing a project/promotion (including client users) can render the
-- logo without needing separate permission to query the clients table.
ALTER TABLE "projects" ADD COLUMN "company_logo" TEXT;

-- Backfill: copy the current logo from each linked client onto its projects.
UPDATE "projects" p
SET "company_logo" = c."logo"
FROM "clients" c
WHERE p."client_id" = c.id
  AND c."logo" IS NOT NULL;
