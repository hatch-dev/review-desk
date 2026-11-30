-- CreateEnum
CREATE TYPE "SearchIntent" AS ENUM ('Informational', 'Commercial', 'Transactional', 'Navigational');

-- AlterTable
-- Adds the extended fields shown on the Content Detail view. All are
-- optional / default-empty so existing seo_content rows need no backfill.
ALTER TABLE "seo_content"
  ADD COLUMN "secondary_keywords" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "search_intent" "SearchIntent",
  ADD COLUMN "reviewer" TEXT,
  ADD COLUMN "content_brief" TEXT,
  ADD COLUMN "seo_requirements" TEXT,
  ADD COLUMN "content_outline" TEXT,
  ADD COLUMN "internal_links" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "external_links" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "meta_title" TEXT,
  ADD COLUMN "meta_description" TEXT,
  ADD COLUMN "attachments" JSONB;
