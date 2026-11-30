-- Track the result of publishing a promotion to LinkedIn
ALTER TABLE "promotions" ADD COLUMN "linkedin_post_urn" TEXT;
ALTER TABLE "promotions" ADD COLUMN "linkedin_post_status" TEXT;
