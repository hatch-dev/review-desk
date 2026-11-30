-- CreateTable
-- SEO Project → Documents. File bytes live in S3 under a private key
-- (storage_key) that is never returned by the API.
CREATE TABLE "seo_documents" (
    "id" SERIAL NOT NULL,
    "seo_project_id" INTEGER NOT NULL,
    "client_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "original_file_name" TEXT NOT NULL,
    "file_extension" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seo_documents_storage_key_key" ON "seo_documents"("storage_key");

-- CreateIndex
CREATE INDEX "seo_documents_seo_project_id_created_at_idx" ON "seo_documents"("seo_project_id", "created_at");

-- CreateIndex
CREATE INDEX "seo_documents_client_id_idx" ON "seo_documents"("client_id");

-- AddForeignKey
ALTER TABLE "seo_documents" ADD CONSTRAINT "seo_documents_seo_project_id_fkey" FOREIGN KEY ("seo_project_id") REFERENCES "seo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_documents" ADD CONSTRAINT "seo_documents_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seo_documents" ADD CONSTRAINT "seo_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
