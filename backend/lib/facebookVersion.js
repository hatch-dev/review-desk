// Facebook Graph API versions don't retire on LinkedIn's predictable monthly
// schedule, so — like lib/instagramVersion.js — this is a plain hardcoded
// default rather than a computed one. Meta typically supports a version for
// about two years after release, so this default is safe for now but will
// eventually need a manual bump. Check the current version at
// https://developers.facebook.com/docs/graph-api/changelog before relying
// on this long-term, and set FACEBOOK_API_VERSION in the env to override.
const DEFAULT_FACEBOOK_VERSION = "v21.0";

const FACEBOOK_VERSION = process.env.FACEBOOK_API_VERSION || DEFAULT_FACEBOOK_VERSION;

module.exports = { FACEBOOK_VERSION };
