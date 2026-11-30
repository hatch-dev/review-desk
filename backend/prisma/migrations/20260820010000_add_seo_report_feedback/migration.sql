-- CreateTable
CREATE TABLE "seo_report_feedback" (
    "id" SERIAL NOT NULL,
    "analytics_report_id" INTEGER,
    "search_console_report_id" INTEGER,
    "parent_id" INTEGER,
    "author_id" INTEGER,
    "author" TEXT NOT NULL,
    "author_role" TEXT,
    "rating" INTEGER,
    "feedback_type" TEXT,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_report_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_report_feedback_analytics_report_id_created_at_idx" ON "seo_report_feedback"("analytics_report_id", "created_at");

-- CreateIndex
CREATE INDEX "seo_report_feedback_search_console_report_id_created_at_idx" ON "seo_report_feedback"("search_console_report_id", "created_at");

-- CreateIndex
CREATE INDEX "seo_report_feedback_parent_id_idx" ON "seo_report_feedback"("parent_id");

-- AddForeignKey
ALTER TABLE "seo_report_feedback" ADD CONSTRAINT "seo_report_feedback_analytics_report_id_fkey" FOREIGN KEY ("analytics_report_id") REFERENCES "seo_analytics_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_report_feedback" ADD CONSTRAINT "seo_report_feedback_search_console_report_id_fkey" FOREIGN KEY ("search_console_report_id") REFERENCES "seo_search_console_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_report_feedback" ADD CONSTRAINT "seo_report_feedback_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "seo_report_feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;
