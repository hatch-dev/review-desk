-- A project can now be assigned to MULTIPLE admins and MULTIPLE clients.
-- projects.admin_id / projects.client_id stay in place as the "primary"
-- admin/client (used for legacy display fields + sensible defaults); these
-- two join tables hold the full set of assignees.

-- CreateTable
CREATE TABLE "project_admins" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "admin_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_clients" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_clients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_admins_project_id_admin_id_key" ON "project_admins"("project_id", "admin_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_clients_project_id_client_id_key" ON "project_clients"("project_id", "client_id");

-- AddForeignKey
ALTER TABLE "project_admins" ADD CONSTRAINT "project_admins_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_admins" ADD CONSTRAINT "project_admins_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_clients" ADD CONSTRAINT "project_clients_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_clients" ADD CONSTRAINT "project_clients_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every project's existing single admin/client becomes its first
-- assignee, so nothing loses access after this migration.
INSERT INTO "project_admins" ("project_id", "admin_id")
SELECT p.id, p.admin_id FROM "projects" p
WHERE p.admin_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO "project_clients" ("project_id", "client_id")
SELECT p.id, p.client_id FROM "projects" p
WHERE p.client_id IS NOT NULL
ON CONFLICT DO NOTHING;
