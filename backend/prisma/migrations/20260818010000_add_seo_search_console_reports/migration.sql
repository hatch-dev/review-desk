-- CreateTable
CREATE TABLE "seo_search_console_reports" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_search_console_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_search_console_reports_seo_project_id_created_at_idx" ON "seo_search_console_reports"("seo_project_id", "created_at");

-- AddForeignKey
ALTER TABLE "seo_search_console_reports" ADD CONSTRAINT "seo_search_console_reports_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_search_console_reports" ADD CONSTRAINT "seo_search_console_reports_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;