-- Per-row fields already parsed by crawlyBacklinks.js
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "harmonic_rank" INTEGER;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "is_suspicious" BOOLEAN;
ALTER TABLE "seo_backlinks" ADD COLUMN IF NOT EXISTS "is_toxic" BOOLEAN;
