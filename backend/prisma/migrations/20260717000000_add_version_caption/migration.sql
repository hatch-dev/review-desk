-- Adds per-slide "content" (caption) to each creative version, so every
-- uploaded image / video / pdf can carry its own editable/deletable text,
-- independent of the promotion-level Caption 1 / Caption 2 fields.
ALTER TABLE "versions" ADD COLUMN "caption" TEXT;
