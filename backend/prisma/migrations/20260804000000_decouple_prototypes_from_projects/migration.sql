-- Prototypes become their own workstream, independent of Projects: they now
-- belong directly to a Client (client_id). project_id is kept only as an
-- optional legacy link.

-- AlterEnum
ALTER TYPE "PrototypeType" ADD VALUE IF NOT EXISTS 'PDF';

-- DropForeignKey
ALTER TABLE "prototypes" DROP CONSTRAINT "prototypes_project_id_fkey";

-- AlterTable: project_id becomes optional
ALTER TABLE "prototypes" ALTER COLUMN "project_id" DROP NOT NULL;

-- AlterTable: add client_id (the new primary owner of a prototype)
ALTER TABLE "prototypes" ADD COLUMN "client_id" INTEGER;

-- AddForeignKey (project_id now SET NULL on delete, since it's just a legacy link)
ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: extra clients an existing prototype has been given access to,
-- beyond its owning client_id above — mirrors project_clients.
CREATE TABLE "prototype_clients" (
    "id" SERIAL NOT NULL,
    "prototype_id" INTEGER NOT NULL,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prototype_clients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prototype_clients_prototype_id_client_id_key" ON "prototype_clients"("prototype_id", "client_id");

-- AddForeignKey
ALTER TABLE "prototype_clients" ADD CONSTRAINT "prototype_clients_prototype_id_fkey"
  FOREIGN KEY ("prototype_id") REFERENCES "prototypes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prototype_clients" ADD CONSTRAINT "prototype_clients_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
