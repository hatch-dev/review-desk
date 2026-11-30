-- AlterTable
-- Records the scopes X actually granted on the token (from the token
-- exchange response's `scope` field) — not the scopes we requested. X can
-- silently grant a subset (e.g. drop "tweet.write") when the app's own
-- "App permissions" setting in the Developer Portal is Read-only, without
-- rejecting the authorization outright. Checked before every publish so a
-- write-incapable token fails fast with an actionable message instead of a
-- raw 403 from X at post time.
ALTER TABLE "twitter_accounts" ADD COLUMN "granted_scopes" TEXT;
