-- AlterTable: mark whether a comment/reply has been edited since it was posted
ALTER TABLE "prototype_comments"
  ADD COLUMN "edited" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable: version history snapshots for a prototype's content
CREATE TABLE "prototype_versions" (
    "id" SERIAL NOT NULL,
    "prototype_id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "label" TEXT,
    "type" "PrototypeType" NOT NULL,
    "html_code" TEXT,
    "external_url" TEXT,
    "file_url" TEXT,
    "thumbnail_url" TEXT,
    "created_by" INTEGER,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prototype_versions_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "prototype_versions"
  ADD CONSTRAINT "prototype_versions_prototype_id_fkey"
  FOREIGN KEY ("prototype_id") REFERENCES "prototypes"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
