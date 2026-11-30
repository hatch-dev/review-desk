// Instagram/Meta Graph API versions don't retire on LinkedIn's predictable
// monthly schedule, so — unlike lib/linkedinVersion.js — this is a plain
// hardcoded default rather than a computed one. Meta typically supports a
// version for about two years after release, so this default is safe for
// now but will eventually need a manual bump. Check the current version at
// https://developers.facebook.com/docs/graph-api/changelog before relying
// on this long-term, and set INSTAGRAM_API_VERSION in the env to override.
const DEFAULT_INSTAGRAM_VERSION = "v25.0";

const INSTAGRAM_VERSION = process.env.INSTAGRAM_API_VERSION || DEFAULT_INSTAGRAM_VERSION;

module.exports = { INSTAGRAM_VERSION };
