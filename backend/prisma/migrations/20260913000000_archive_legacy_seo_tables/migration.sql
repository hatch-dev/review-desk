-- REVIEW DESK ONLY — runs BEFORE the new SEO Dashboard migrations
-- (20260914000000 onwards, ported from Promodash).
--
-- WHY: the old SEO Dashboard on Review Desk created tables with the SAME
-- names the new SEO Dashboard uses (seo_projects, seo_tasks, seo_todos,
-- seo_keywords, seo_backlinks) but with a completely different shape. The
-- new migrations are written with CREATE TABLE IF NOT EXISTS, so on this
-- database they would silently skip creating those tables and then fail
-- (or worse: 20260918000000 runs DELETE FROM "seo_backlinks").
--
-- WHAT THIS DOES: nothing is deleted. Every existing public.seo_* table and
-- the old SEO-only enum types are MOVED, with all their rows, indexes and
-- constraints, into a separate schema called "seo_legacy". Prisma only
-- looks at the "public" schema, so the app no longer sees them, and the new
-- SEO tables can then be created cleanly in "public".
--
-- NON-SEO TABLES ARE NOT TOUCHED (users, clients, projects, campaigns,
-- promotions, versions, comments, prototypes, linkedin/instagram/facebook/
-- twitter accounts, notifications ...).
--
-- To look at the old data later:   SELECT * FROM seo_legacy.seo_keywords;
-- To delete it for good (optional, only once you are sure you don't need it):
--   DROP SCHEMA seo_legacy CASCADE;

CREATE SCHEMA IF NOT EXISTS "seo_legacy";

-- 1. Move every old public.seo_* table (with its data) into seo_legacy.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename LIKE 'seo\_%'
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'seo_legacy' AND tablename = t.tablename
    ) THEN
      RAISE EXCEPTION 'seo_legacy.% already exists — refusing to overwrite it', t.tablename;
    END IF;
    EXECUTE format('ALTER TABLE public.%I SET SCHEMA "seo_legacy"', t.tablename);
  END LOOP;
END $$;

-- 2. Move the old SEO-only enum types too (the new SEO schema re-creates
--    "SeoProjectStatus" itself and uses plain TEXT for everything else).
--    The moved legacy tables keep pointing at them, so no data changes.
DO $$
DECLARE
  e text;
BEGIN
  FOREACH e IN ARRAY ARRAY[
    'SeoProjectStatus', 'SeoTaskPriority', 'SeoTaskStatus',
    'KeywordStatus', 'KeywordCompetition',
    'BacklinkType', 'BacklinkStatus',
    'ContentType', 'ContentStatus', 'SearchIntent',
    'SeoTechnicalCategory', 'SeoTechnicalPriority', 'SeoTechnicalStatus'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typname = e
    ) AND NOT EXISTS (
      -- safety: never move a type that a non-SEO public table still uses
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND udt_schema = 'public' AND udt_name = e
    ) THEN
      EXECUTE format('ALTER TYPE public.%I SET SCHEMA "seo_legacy"', e);
    END IF;
  END LOOP;
END $$;
