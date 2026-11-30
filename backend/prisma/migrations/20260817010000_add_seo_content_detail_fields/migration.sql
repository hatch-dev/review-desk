-- AlterEnum
-- Expands the SEO Content workflow from (Draft, InReview, Published) to the
-- full pipeline: Draft -> InProgress -> InReview -> Approved -> Published,
-- plus a NeedsUpdate state for content that has to be revisited after going
-- live. Existing rows keep their current status untouched.
ALTER TYPE "ContentStatus" ADD VALUE 'InProgress' AFTER 'Draft';
ALTER TYPE "ContentStatus" ADD VALUE 'Approved' AFTER 'InReview';
ALTER TYPE "ContentStatus" ADD VALUE 'NeedsUpdate' AFTER 'Published';
