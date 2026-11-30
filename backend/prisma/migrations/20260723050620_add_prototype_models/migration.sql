/*
  Warnings:

  - You are about to drop the `Prototype` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PrototypeComment` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "Prototype" DROP CONSTRAINT "Prototype_createdById_fkey";

-- DropForeignKey
ALTER TABLE "Prototype" DROP CONSTRAINT "Prototype_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PrototypeComment" DROP CONSTRAINT "PrototypeComment_authorId_fkey";

-- DropForeignKey
ALTER TABLE "PrototypeComment" DROP CONSTRAINT "PrototypeComment_prototypeId_fkey";

-- DropTable
DROP TABLE "Prototype";

-- DropTable
DROP TABLE "PrototypeComment";

-- CreateTable
CREATE TABLE "prototypes" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "slug" TEXT,
    "type" "PrototypeType" NOT NULL DEFAULT 'HTML',
    "html_code" TEXT,
    "external_url" TEXT,
    "file_url" TEXT,
    "thumbnail_url" TEXT,
    "status" "PrototypeStatus" NOT NULL DEFAULT 'Draft',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prototypes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prototype_comments" (
    "id" SERIAL NOT NULL,
    "prototype_id" INTEGER NOT NULL,
    "author_id" INTEGER,
    "author" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prototype_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prototypes_slug_key" ON "prototypes"("slug");

-- AddForeignKey
ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prototype_comments" ADD CONSTRAINT "prototype_comments_prototype_id_fkey" FOREIGN KEY ("prototype_id") REFERENCES "prototypes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
