// Backlinks provider (replaces Crawly for the Backlinks module).
//
//   1. Keywords Everywhere  get_domain_backlinks  → the referring-domain list
//      (KEYWORDS_EVERYWHERE_API_KEY, paid credits: 1 per backlink returned)
//   2. Open PageRank        domains/bulk          → summary for the project
//      domain (score, rank, referring-domain count) + a quality rating for
//      each listed source domain (OPEN_PAGERANK_API_KEY — the same key and
//      API that Website Authority already uses)
//
// Either one alone still produces a saved result:
//   - KE only   → list without quality ratings / authority score
//   - OPR only  → summary (count + score) without the domain list
// Missing metrics stay null (shown as N/A), never 0.
//
// Everything must fit in the frontend's 15s request window.

const { httpError } = require("./crawlyBacklinks");
const { getOpenPageRankKey } = require("./openPageRank");
const { fetchKeywordsEverywhereBacklinks, getKeywordsEverywhereKey } = require("./keywordsEverywhereBacklinks");
const { scoreDomainsOpenPageRank, ratingFromOpenPageRank, OPR_BULK_MAX } = require("./openPageRankBulk");

const TOTAL_BUDGET_MS = 13000;
const FIRST_STAGE_TIMEOUT_MS = 9000;
const MIN_RATING_WINDOW_MS = 1500;
const MAX_RATING_TIMEOUT_MS = 4500;

const SOURCE_KE = "keywords_everywhere";
const SOURCE_OPR = "openpagerank";

function reasonOf(err) {
  return (err && err.message) || "request failed";
}

async function fetchBacklinks(domain) {
  const hasKe = Boolean(getKeywordsEverywhereKey());
  const hasOpr = Boolean(getOpenPageRankKey());
  if (!hasKe && !hasOpr) {
    throw httpError(
      "Backlinks are not configured: set KEYWORDS_EVERYWHERE_API_KEY and/or OPEN_PAGERANK_API_KEY on the server.",
      500,
      "BACKLINKS_NOT_CONFIGURED"
    );
  }

  const startedAt = Date.now();
  const [keResult, oprResult] = await Promise.allSettled([
    hasKe ? fetchKeywordsEverywhereBacklinks(domain, { timeoutMs: FIRST_STAGE_TIMEOUT_MS }) : Promise.resolve(null),
    hasOpr ? scoreDomainsOpenPageRank([domain], { timeoutMs: FIRST_STAGE_TIMEOUT_MS }) : Promise.resolve(null),
  ]);

  const ke = keResult.status === "fulfilled" ? keResult.value : null;
  const keError = keResult.status === "rejected" ? keResult.reason : null;
  const oprBulk = oprResult.status === "fulfilled" ? oprResult.value : null;
  const oprError = oprResult.status === "rejected" ? oprResult.reason : null;
  const target = oprBulk ? oprBulk.byDomain.get(domain) || null : null;

  // Nothing usable from either provider → fail; previous data stays current.
  if (!ke && !target) {
    const primary = keError || oprError;
    if (!primary) {
      throw httpError("Open PageRank returned no result for this domain.", 502, "OPR_UNEXPECTED_RESPONSE");
    }
    if (keError && oprError) {
      primary.message = `Backlinks search failed. Keywords Everywhere: ${reasonOf(keError)} Open PageRank: ${reasonOf(oprError)}`;
    }
    throw primary;
  }

  const notes = [];
  // Missing keys are a server-config detail: log them, don't show them to users.
  if (!hasKe) console.warn("[backlinks] KEYWORDS_EVERYWHERE_API_KEY is not set — referring-domain list skipped", JSON.stringify({ domain }));
  if (keError) notes.push(`The referring-domain list could not be fetched from Keywords Everywhere (${reasonOf(keError)}).`);
  if (!hasOpr) console.warn("[backlinks] OPEN_PAGERANK_API_KEY is not set — authority score and ratings skipped", JSON.stringify({ domain }));
  if (oprError) notes.push(`Open PageRank summary failed (${reasonOf(oprError)}).`);
  if (oprBulk && (!target || !target.found)) notes.push("Open PageRank has no data for this domain yet.");

  // Quality rating per listed source domain (one extra OPR call, ≤100 domains).
  let rows = ke ? ke.rows.map((r) => ({ ...r, domainRating: null, pageRankRank: null })) : [];
  let ratingsStatus = rows.length ? "skipped" : "none";
  if (rows.length && hasOpr && !oprError) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining >= MIN_RATING_WINDOW_MS) {
      const toScore = [...rows].sort((a, b) => b.linkCount - a.linkCount).slice(0, OPR_BULK_MAX).map((r) => r.sourceDomain);
      try {
        const scored = await scoreDomainsOpenPageRank(toScore, { timeoutMs: Math.min(remaining, MAX_RATING_TIMEOUT_MS) });
        rows = rows.map((r) => {
          const s = scored.byDomain.get(r.sourceDomain);
          return s ? { ...r, domainRating: ratingFromOpenPageRank(s.openPageRank), pageRankRank: s.rank } : r;
        });
        ratingsStatus = "ok";
      } catch (err) {
        ratingsStatus = "error";
        notes.push(`Quality ratings could not be fetched from Open PageRank (${reasonOf(err)}).`);
      }
    } else {
      notes.push("Quality ratings were skipped to stay within the request time limit.");
    }
  }
  if (ke && !ke.isCompleteList) {
    notes.push(`Showing the top ${ke.requestedLimit} backlinks returned by Keywords Everywhere (partial list).`);
  }

  const listComplete = Boolean(ke && ke.isCompleteList);
  const result = {
    source: ke ? SOURCE_KE : SOURCE_OPR,
    rows: rows.map((r) => ({
      sourceDomain: r.sourceDomain,
      linkCount: r.linkCount,
      domainRating: r.domainRating,
      pageRankRank: r.pageRankRank,
      harmonicRank: null,
      isSuspicious: null,
      isToxic: null,
    })),
    rawRecordCount: ke ? ke.rawRecordCount : 0,
    // Only a complete KE list is a real total; a capped list is not.
    // (self-links / invalid records excluded).
    totalBacklinks: listComplete ? rows.reduce((sum, r) => sum + r.linkCount, 0) : null,
    totalReferringDomains: target?.referringDomains ?? (listComplete ? rows.length : null),
    listedReferringDomains: listComplete ? rows.length : null,
    listLimit: ke ? ke.requestedLimit : null,
    listOffset: ke ? 0 : null,
    authorityScore: target?.openPageRank ?? null,
    harmonicRank: null,
    pageRankRank: target?.rank ?? null,
    hostCount: null,
    warning: notes.length ? notes.join(" ") : null,
    raw: {
      provider: { list: ke ? SOURCE_KE : null, summary: target ? SOURCE_OPR : null, ratings: ratingsStatus },
      keywordsEverywhere: ke ? ke.raw : null,
      openPageRank: target ? { as_of: oprBulk.asOf, result: target } : null,
      warning: notes.length ? notes.join(" ") : null,
    },
    diagnostics: {
      domain,
      elapsedMs: Date.now() - startedAt,
      keLinks: ke ? ke.rawRecordCount : null,
      keDomains: ke ? ke.rows.length : null,
      keCredits: ke ? ke.creditsConsumed : null,
      keError: keError ? keError.code || null : null,
      oprFound: target ? target.found : null,
      oprError: oprError ? oprError.code || null : null,
      ratingsStatus,
    },
  };
  console.log("[backlinks] provider result", JSON.stringify(result.diagnostics));
  return result;
}

module.exports = { fetchBacklinks, SOURCE_KE, SOURCE_OPR };
