-- AlterTable: scope a pin to the specific PDF page it was dropped on.
-- NULL = not a PDF pin (or a PDF pin created before this column existed),
-- in which case it keeps showing everywhere it already did.
ALTER TABLE "prototype_comments"
  ADD COLUMN "page" INTEGER;
 