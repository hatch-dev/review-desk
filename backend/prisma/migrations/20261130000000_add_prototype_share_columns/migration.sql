-- DEF-007 (forward fix): schema.prisma defines these `prototypes` columns but no
-- earlier migration creates them — existing databases received them outside the
-- migration history, so a database built purely from migrations was missing them.
-- Idempotent: a no-op on databases that already have the columns / index.
ALTER TABLE "prototypes" ADD COLUMN IF NOT EXISTS "current_version_label" TEXT;
ALTER TABLE "prototypes" ADD COLUMN IF NOT EXISTS "share_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "prototypes" ADD COLUMN IF NOT EXISTS "share_token" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "prototypes_share_token_key" ON "prototypes"("share_token");
