-- AlterTable: scope comments to the prototype version that was live when they were posted.
-- NULL = the comment belongs to whatever content is currently live.
ALTER TABLE "prototype_comments"
  ADD COLUMN "version_id" INTEGER;

-- AddForeignKey
ALTER TABLE "prototype_comments"
  ADD CONSTRAINT "prototype_comments_version_id_fkey"
  FOREIGN KEY ("version_id") REFERENCES "prototype_versions"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;