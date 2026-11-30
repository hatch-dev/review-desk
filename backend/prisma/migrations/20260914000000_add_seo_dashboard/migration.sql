-- REWRITTEN 2026-09-16.
--
-- The original version of this migration created a table called "SeoClient"
-- (PascalCase, TEXT id, TEXT "clientId" referencing a table literally named
-- "Client"). That table never matched any model in schema.prisma: the real
-- model is SeoDashboardClient, mapped to "seo_dashboard_clients", with an
-- Int clientId referencing "clients" (the actual @@map'd Client table). No
-- migration in this repo ever created seo_projects, seo_tasks, seo_todos,
-- seo_keywords, or seo_backlinks either -- those tables existed in the
-- database previously without ever being created by a checked-in migration
-- (most likely from an earlier `prisma db push` against the old, abandoned
-- SEO implementation). Migrations 20260915 and 20260916 were later added as
-- plain ALTER/RENAME statements against those tables, which is why they
-- fail the moment the tables are gone: no migration in the history actually
-- creates them.
--
-- Now that every seo_* table has been intentionally dropped from the
-- database, this migration is rewritten to be the single source of truth
-- that creates the complete, current SEO schema from nothing, matching
-- schema.prisma exactly. Migrations 20260915 and 20260916 have been turned
-- into no-ops (see their migration.sql files) since the columns/renames
-- they used to apply are now created correctly here directly.
--
-- All statements are written defensively (IF NOT EXISTS / guarded CREATE
-- TYPE / DROP CONSTRAINT IF EXISTS) so this migration is safe to run
-- against a database that may still have partial leftover SEO objects.

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "SeoProjectStatus" AS ENUM ('Active', 'OnHold', 'Completed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable: seo_dashboard_clients
CREATE TABLE IF NOT EXISTS "seo_dashboard_clients" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_dashboard_clients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "seo_dashboard_clients_client_id_key" ON "seo_dashboard_clients"("client_id");

-- AddForeignKey
ALTER TABLE "seo_dashboard_clients" DROP CONSTRAINT IF EXISTS "seo_dashboard_clients_client_id_fkey";
ALTER TABLE "seo_dashboard_clients"
  ADD CONSTRAINT "seo_dashboard_clients_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: seo_projects
CREATE TABLE IF NOT EXISTS "seo_projects" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "website_url" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "status" "SeoProjectStatus" NOT NULL DEFAULT 'Active',
    "progress" INTEGER,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_projects_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_projects" DROP CONSTRAINT IF EXISTS "seo_projects_client_id_fkey";
ALTER TABLE "seo_projects"
  ADD CONSTRAINT "seo_projects_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: seo_tasks
CREATE TABLE IF NOT EXISTS "seo_tasks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "due_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_tasks_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_tasks" DROP CONSTRAINT IF EXISTS "seo_tasks_seo_project_id_fkey";
ALTER TABLE "seo_tasks"
  ADD CONSTRAINT "seo_tasks_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: seo_todos
CREATE TABLE IF NOT EXISTS "seo_todos" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_todos_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_todos" DROP CONSTRAINT IF EXISTS "seo_todos_seo_project_id_fkey";
ALTER TABLE "seo_todos"
  ADD CONSTRAINT "seo_todos_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: seo_keywords
-- Note: the physical column is named "rank_position" directly (not "rank")
-- because "rank" collides with Postgres's built-in RANK() ordered-set
-- aggregate in some unqualified query contexts. The Prisma model field is
-- still `rank`, mapped via @map("rank_position"), so the API/app code is
-- unaffected. This is the fix that migration 20260916 used to apply via a
-- RENAME COLUMN; it is now baked in from the start.
CREATE TABLE IF NOT EXISTS "seo_keywords" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "keyword" TEXT NOT NULL,
    "rank_position" INTEGER,
    "search_volume" INTEGER,
    "url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_keywords_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_keywords" DROP CONSTRAINT IF EXISTS "seo_keywords_seo_project_id_fkey";
ALTER TABLE "seo_keywords"
  ADD CONSTRAINT "seo_keywords_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: seo_backlinks
CREATE TABLE IF NOT EXISTS "seo_backlinks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "source_url" TEXT NOT NULL,
    "target_url" TEXT,
    "anchor_text" TEXT,
    "domain_authority" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seo_backlinks_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_backlinks" DROP CONSTRAINT IF EXISTS "seo_backlinks_seo_project_id_fkey";
ALTER TABLE "seo_backlinks"
  ADD CONSTRAINT "seo_backlinks_seo_project_id_fkey"
  FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
