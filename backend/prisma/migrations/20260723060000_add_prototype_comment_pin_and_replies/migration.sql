-- AlterTable
ALTER TABLE "prototype_comments"
  ADD COLUMN "x" DOUBLE PRECISION,
  ADD COLUMN "y" DOUBLE PRECISION,
  ADD COLUMN "parent_id" INTEGER;

-- AddForeignKey (self-relation for threaded replies)
ALTER TABLE "prototype_comments"
  ADD CONSTRAINT "prototype_comments_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "prototype_comments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
