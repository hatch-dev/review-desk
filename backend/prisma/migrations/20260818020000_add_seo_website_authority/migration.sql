-- CreateTable
CREATE TABLE "seo_website_authority" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "domain" TEXT NOT NULL,
    "da" INTEGER,
    "pa" INTEGER,
    "spam_score" INTEGER,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_website_authority_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_website_authority_seo_project_id_created_at_idx" ON "seo_website_authority"("seo_project_id", "created_at");

-- AddForeignKey
ALTER TABLE "seo_website_authority" ADD CONSTRAINT "seo_website_authority_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_website_authority" ADD CONSTRAINT "seo_website_authority_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;