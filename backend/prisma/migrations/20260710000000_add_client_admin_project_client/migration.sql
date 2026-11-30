-- AlterTable: clients gets an owning admin
ALTER TABLE "clients" ADD COLUMN     "admin_id" INTEGER;

-- AlterTable: projects gets a real FK to clients (in addition to the legacy
-- free-text "client" column, which stays for backward compatibility/display)
ALTER TABLE "projects" ADD COLUMN     "client_id" INTEGER;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: link existing projects to a client row where one of the
-- project's clientUsers emails matches a client's email.
UPDATE "projects" p
SET "client_id" = c.id
FROM "clients" c
WHERE p."client_id" IS NULL
  AND c.email = ANY(p."client_users");

-- Backfill: for any client that now has at least one project whose admin_id
-- is set, adopt that admin as the client's owning admin (best-effort guess
-- for existing data; review/reassign via Super Admin afterwards).
UPDATE "clients" c
SET "admin_id" = sub.admin_id
FROM (
  SELECT DISTINCT ON (p.client_id) p.client_id, p.admin_id
  FROM "projects" p
  WHERE p.client_id IS NOT NULL AND p.admin_id IS NOT NULL
  ORDER BY p.client_id, p.created_at ASC
) sub
WHERE c.id = sub.client_id AND c.admin_id IS NULL;

-- Backfill: keep projects.admin_id consistent with the (now authoritative)
-- clients.admin_id for every linked project.
UPDATE "projects" p
SET "admin_id" = c."admin_id"
FROM "clients" c
WHERE p."client_id" = c.id;
