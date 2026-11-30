-- CreateEnum
CREATE TYPE "SeoTaskPriority" AS ENUM ('High', 'Medium', 'Low');

-- CreateEnum
CREATE TYPE "SeoTaskStatus" AS ENUM ('Pending', 'InProgress', 'Done');

-- CreateTable
CREATE TABLE "seo_tasks" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "priority" "SeoTaskPriority" NOT NULL DEFAULT 'Medium',
    "status" "SeoTaskStatus" NOT NULL DEFAULT 'Pending',
    "due_date" DATE,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seo_todos" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "is_done" BOOLEAN NOT NULL DEFAULT false,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_todos_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "seo_tasks" ADD CONSTRAINT "seo_tasks_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_tasks" ADD CONSTRAINT "seo_tasks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_todos" ADD CONSTRAINT "seo_todos_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_todos" ADD CONSTRAINT "seo_todos_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;