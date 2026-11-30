-- Review Desk copy of Promodash's 20260917000000_fix_facebook_and_seo_schema,
-- SEO part ONLY. The Facebook part was intentionally left out: Review Desk's
-- facebook_accounts / facebook_pages / promotions.facebook_* columns were
-- already created with the correct shape by 20260904000000, so there is
-- nothing to fix there and live Facebook data is not touched.
-- Additive/idempotent only. No DROP TABLE, no data deletion.

-- ── 4. SEO Dashboard: create/repair every table, additive only ─────────
DO $$ BEGIN
    CREATE TYPE "SeoProjectStatus" AS ENUM ('Active', 'OnHold', 'Completed');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "seo_dashboard_clients" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seo_dashboard_clients_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "seo_dashboard_clients_client_id_key" ON "seo_dashboard_clients"("client_id");
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_dashboard_clients" ADD CONSTRAINT "seo_dashboard_clients_client_id_fkey"
      FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

CREATE TABLE IF NOT EXISTS "seo_projects" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "website_url" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "status" "SeoProjectStatus" NOT NULL DEFAULT 'Active',
    "progress" INTEGER,
    "client_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seo_projects_pkey" PRIMARY KEY ("id")
);
-- In case seo_projects pre-existed (e.g. from an old, untracked db push)
-- without these columns, add whichever are missing without touching rows.
ALTER TABLE "seo_projects" ADD COLUMN IF NOT EXISTS "website_url" TEXT NOT NULL DEFAULT '';
ALTER TABLE "seo_projects" ADD COLUMN IF NOT EXISTS "location" TEXT NOT NULL DEFAULT '';
ALTER TABLE "seo_projects" ADD COLUMN IF NOT EXISTS "progress" INTEGER;
ALTER TABLE "seo_projects" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_projects" ADD CONSTRAINT "seo_projects_client_id_fkey"
      FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

CREATE TABLE IF NOT EXISTS "seo_tasks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "due_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seo_tasks_pkey" PRIMARY KEY ("id")
);
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_tasks" ADD CONSTRAINT "seo_tasks_seo_project_id_fkey"
      FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

CREATE TABLE IF NOT EXISTS "seo_todos" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seo_todos_pkey" PRIMARY KEY ("id")
);
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_todos" ADD CONSTRAINT "seo_todos_seo_project_id_fkey"
      FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- seo_keywords: the model field is `rank` but the physical column is
-- "rank_position" (avoids colliding with Postgres's RANK() function).
CREATE TABLE IF NOT EXISTS "seo_keywords" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "keyword" TEXT NOT NULL,
    "rank_position" INTEGER,
    "search_volume" INTEGER,
    "url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "seo_keywords_pkey" PRIMARY KEY ("id")
);
-- If an old, untracked copy of this table used "rank" instead, rename it
-- rather than adding a second column — this is what preserves keyword
-- ranking history instead of losing it.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'seo_keywords' AND column_name = 'rank'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'seo_keywords' AND column_name = 'rank_position'
  ) THEN
    ALTER TABLE "seo_keywords" RENAME COLUMN "rank" TO "rank_position";
  END IF;
END $$;
ALTER TABLE "seo_keywords" ADD COLUMN IF NOT EXISTS "rank_position" INTEGER;
ALTER TABLE "seo_keywords" ADD COLUMN IF NOT EXISTS "search_volume" INTEGER;
ALTER TABLE "seo_keywords" ADD COLUMN IF NOT EXISTS "url" TEXT;
ALTER TABLE "seo_keywords" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_seo_project_id_fkey"
      FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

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
DO $$
BEGIN
  BEGIN
    ALTER TABLE "seo_backlinks" ADD CONSTRAINT "seo_backlinks_seo_project_id_fkey"
      FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;
