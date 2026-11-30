-- CreateEnum
CREATE TYPE "PrototypeType" AS ENUM ('HTML', 'URL', 'IMAGE');

-- CreateEnum
CREATE TYPE "PrototypeStatus" AS ENUM ('Draft', 'InReview', 'Approved', 'Archived');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "FileType" ADD VALUE 'video';
ALTER TYPE "FileType" ADD VALUE 'file';

-- CreateTable
CREATE TABLE "Prototype" (
    "id" SERIAL NOT NULL,
    "projectId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "slug" TEXT,
    "type" "PrototypeType" NOT NULL DEFAULT 'HTML',
    "htmlCode" TEXT,
    "externalUrl" TEXT,
    "fileUrl" TEXT,
    "thumbnailUrl" TEXT,
    "status" "PrototypeStatus" NOT NULL DEFAULT 'Draft',
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Prototype_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrototypeComment" (
    "id" SERIAL NOT NULL,
    "prototypeId" INTEGER NOT NULL,
    "authorId" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrototypeComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Prototype_slug_key" ON "Prototype"("slug");

-- AddForeignKey
ALTER TABLE "Prototype" ADD CONSTRAINT "Prototype_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prototype" ADD CONSTRAINT "Prototype_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrototypeComment" ADD CONSTRAINT "PrototypeComment_prototypeId_fkey" FOREIGN KEY ("prototypeId") REFERENCES "Prototype"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrototypeComment" ADD CONSTRAINT "PrototypeComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
