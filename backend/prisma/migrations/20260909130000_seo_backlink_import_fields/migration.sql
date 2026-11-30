-- Adds the fields needed to import the team's date-grouped Backlinks XLSX
-- report (Date section headers + Task Name / Profile Links / DA / PA / SS /
-- Backlinks / Email Id-Username rows). Deliberately no password column —
-- the report's Password column is read and discarded during import, never
-- persisted.
ALTER TABLE "seo_backlinks" ADD COLUMN "backlink_date"   DATE;
ALTER TABLE "seo_backlinks" ADD COLUMN "task_name"       TEXT;
ALTER TABLE "seo_backlinks" ADD COLUMN "profile_link"    TEXT;
ALTER TABLE "seo_backlinks" ADD COLUMN "page_authority"  INTEGER;
ALTER TABLE "seo_backlinks" ADD COLUMN "spam_score"      INTEGER;
ALTER TABLE "seo_backlinks" ADD COLUMN "email_username"  TEXT;
