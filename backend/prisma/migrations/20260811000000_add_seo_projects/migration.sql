-- CreateEnum
CREATE TYPE "SeoProjectStatus" AS ENUM ('Active', 'OnHold', 'Completed');

-- CreateTable
CREATE TABLE "seo_projects" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "client_id" INTEGER NOT NULL,
    "status" "SeoProjectStatus" NOT NULL DEFAULT 'Active',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_projects_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_projects" ADD CONSTRAINT "seo_projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_projects" ADD CONSTRAINT "seo_projects_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;