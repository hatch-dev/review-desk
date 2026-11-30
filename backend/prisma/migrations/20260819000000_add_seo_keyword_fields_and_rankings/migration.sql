-- CreateEnum
CREATE TYPE "KeywordCompetition" AS ENUM ('High', 'Low');

-- AlterTable
ALTER TABLE "seo_keywords" ADD COLUMN     "competition" "KeywordCompetition",
ADD COLUMN     "cpc" DECIMAL(10,2);

-- CreateTable
CREATE TABLE "seo_keyword_rankings" (
    "id" SERIAL NOT NULL,
    "seo_keyword_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "rank" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seo_keyword_rankings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seo_keyword_rankings_seo_keyword_id_date_idx" ON "seo_keyword_rankings"("seo_keyword_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "seo_keyword_rankings_seo_keyword_id_date_key" ON "seo_keyword_rankings"("seo_keyword_id", "date");

-- AddForeignKey
ALTER TABLE "seo_keyword_rankings" ADD CONSTRAINT "seo_keyword_rankings_seo_keyword_id_fkey" FOREIGN KEY ("seo_keyword_id") REFERENCES "seo_keywords"("id") ON DELETE CASCADE ON UPDATE CASCADE;