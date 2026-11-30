-- AlterTable: projects can now have their OWN logo, independent of the
-- client's logo. "company_logo" (added in 20260717010000_add_client_logo)
-- stays as-is — it's the denormalized copy of the client's logo and keeps
-- acting as the DEFAULT for a project. This new "logo" column, when set,
-- overrides that default for this project only.
ALTER TABLE "projects" ADD COLUMN "logo" TEXT;
