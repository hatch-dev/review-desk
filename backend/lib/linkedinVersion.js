// LinkedIn versions its REST API monthly (LinkedIn-Version: YYYYMM) and
// supports each version for roughly 12 months before retiring it — a
// retired version fails every request with "Requested version ... is not
// active". A hardcoded value (e.g. "202408") WILL eventually go stale and
// silently break publishing again, exactly like it already did once.
//
// Instead of hardcoding, this computes a version a few months behind the
// server's current date. That's always safely inside LinkedIn's supported
// window without needing manual bumps, and avoids requesting a version
// LinkedIn hasn't rolled out yet (new versions can take a little time to
// propagate after the start of the month).
//
// Set LINKEDIN_API_VERSION in the env to pin an exact version instead (e.g.
// for testing against a specific release) — that always wins over the
// computed default.
const BUFFER_MONTHS = 3;

function computeDefaultLinkedInVersion() {
  const d = new Date();
  d.setMonth(d.getMonth() - BUFFER_MONTHS);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yyyy}${mm}`;
}

const LINKEDIN_VERSION = process.env.LINKEDIN_API_VERSION || computeDefaultLinkedInVersion();

module.exports = { LINKEDIN_VERSION, computeDefaultLinkedInVersion };
