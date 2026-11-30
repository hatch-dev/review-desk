-- A client can now be managed by MULTIPLE admins. clients.admin_id stays in
-- place as the "primary" admin (used for legacy display/filtering + a sane
-- default), while this join table holds the full set of managing admins.

-- CreateTable
CREATE TABLE "client_admins" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "admin_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_admins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_admins_client_id_admin_id_key" ON "client_admins"("client_id", "admin_id");

-- AddForeignKey
ALTER TABLE "client_admins" ADD CONSTRAINT "client_admins_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_admins" ADD CONSTRAINT "client_admins_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every client's existing single admin becomes its first manager,
-- so nothing loses access after this migration.
INSERT INTO "client_admins" ("client_id", "admin_id")
SELECT c.id, c.admin_id FROM "clients" c
WHERE c.admin_id IS NOT NULL
ON CONFLICT DO NOTHING;
