-- AlterTable: hide/show toggle for a comment thread (reply UI in Image 2)
ALTER TABLE "prototype_comments"
  ADD COLUMN "resolved" BOOLEAN NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "AnnotationType" AS ENUM ('rectangle', 'arrow', 'pencil', 'text');

-- CreateTable: version-scoped shapes drawn with the rectangle/arrow/pencil/text tools
CREATE TABLE "prototype_annotations" (
    "id" SERIAL NOT NULL,
    "prototype_id" INTEGER NOT NULL,
    "version_id" INTEGER,
    "author_id" INTEGER,
    "author" TEXT NOT NULL,
    "type" "AnnotationType" NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prototype_annotations_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "prototype_annotations"
  ADD CONSTRAINT "prototype_annotations_prototype_id_fkey"
  FOREIGN KEY ("prototype_id") REFERENCES "prototypes"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prototype_annotations"
  ADD CONSTRAINT "prototype_annotations_version_id_fkey"
  FOREIGN KEY ("version_id") REFERENCES "prototype_versions"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
