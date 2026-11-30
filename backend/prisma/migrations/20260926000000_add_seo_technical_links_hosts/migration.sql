-- AlterTable: seo_technical_crawls
ALTER TABLE "seo_technical_crawls" ADD COLUMN "issue_summary" JSONB;

-- AlterTable: seo_technical_site_audits
ALTER TABLE "seo_technical_site_audits" ADD COLUMN "host_variants" JSONB;
