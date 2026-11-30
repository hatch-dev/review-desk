const { resolveGeoTargeting } = require("./serpGeo");

const SERPAPI_ENDPOINT = "https://serpapi.com/search.json";

const RESULTS_PER_PAGE = 10;

const DEFAULT_MAX_RESULTS = 100;
const MIN_MAX_RESULTS = 10;
const MAX_MAX_RESULTS = 100;

function maxResultsToCheck() {
  const raw = parseInt(process.env.SEO_RANK_MAX_RESULTS || "", 10);
  if (!Number.isFinite(raw)) return DEFAULT_MAX_RESULTS;
  return Math.min(Math.max(raw, MIN_MAX_RESULTS), MAX_MAX_RESULTS);
}

// Key used to de-duplicate the same URL if Google repeats it across pages.
function resultKey(url) {
  return String(url || "").trim().replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
}

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function unwrapGoogleRedirect(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "google.com" || host.endsWith(".google.com")) {
      const inner = u.searchParams.get("q") || u.searchParams.get("url") || u.searchParams.get("continue");
      if (inner && inner !== url) return inner;
    }
  } catch {
    // not a parseable URL, nothing to unwrap
  }
  return null;
}

function hostnameOf(rawUrl) {
  if (!rawUrl) return "";
  let candidate = String(rawUrl).trim();
  candidate = candidate.split(/\s|›|\|/)[0];
  if (!candidate) return "";
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    // leave as-is if it isn't valid percent-encoding
  }
  const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  try {
    const unwrapped = unwrapGoogleRedirect(withScheme);
    if (unwrapped) return hostnameOf(unwrapped);
    return new URL(withScheme).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

// A search result "belongs" to the project's site if its hostname matches
// exactly, or is a subdomain of it (e.g. blog.example.com for example.com).
function isSameSite(resultUrl, targetDomain) {
  const host = hostnameOf(resultUrl);
  if (!host || !targetDomain) return false;
  return host === targetDomain || host.endsWith(`.${targetDomain}`);
}

// Pulls a usable URL/domain string out of one organic result entry.
// Google sometimes omits "link" and only gives "displayed_link".
function organicResultUrl(r) {
  return r.link || r.url || r.displayed_link || "";
}


function extractLocalPlaces(localResults) {
  if (!localResults) return [];
  if (Array.isArray(localResults.places)) return localResults.places;
  if (localResults.place_results && typeof localResults.place_results === "object") {
    return [localResults.place_results];
  }
  if (Array.isArray(localResults)) return localResults;
  return [];
}

function localResultUrl(p) {
  return p.website || p.links?.website || p.link || "";
}

// One SerpApi page fetch (one Google results page). `start` is Google's
// zero-based result offset: 0 = page 1, 10 = page 2, 20 = page 3, ...
async function fetchSerpPage({ keyword, apiKey, geo, start }) {
  const params = new URLSearchParams({
    engine: "google",
    q: keyword,
    location: geo.location,
    google_domain: geo.googleDomain,
    hl: geo.hl,
    api_key: apiKey,
  });
  if (geo.gl) params.set("gl", geo.gl);
  if (start > 0) params.set("start", String(start));

  let response;
  try {
    response = await fetch(`${SERPAPI_ENDPOINT}?${params.toString()}`);
  } catch {
    throw httpError("Could not reach the ranking search provider.", 502);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw httpError("Ranking search provider returned an invalid response.", 502);
  }

  if (!response.ok || data.error) {
    throw httpError(data.error || `Ranking search provider error (${response.status}).`, 502);
  }

  // Requested params minus the API key, safe to include in debug output.
  const requestParams = Object.fromEntries(params);
  delete requestParams.api_key;

  return { data, requestParams };
}


async function checkKeywordRanking({ keyword, websiteUrl, location }) {
  const apiKey = process.env.SERPAPI_KEY || "";
  if (!apiKey) {
    throw httpError("Keyword ranking is not configured: set SERPAPI_KEY on the server.", 500);
  }

  const targetDomain = hostnameOf(websiteUrl);
  if (!targetDomain) {
    throw httpError("This project's Website URL is invalid.", 400);
  }
  if (!location) {
    throw httpError("This project's Location is required.", 400);
  }

  const geo = await resolveGeoTargeting(location);

  const maxResults = maxResultsToCheck();
  const maxPages = Math.ceil(maxResults / RESULTS_PER_PAGE);

  const allOrganic = [];
  const seen = new Set();
  let adsCount = 0;
  let localPlaces = [];
  let pagesFetched = 0;
  let lastRequestParams = null;
  let match = null;
  let matchRank = null; // real organic position, counted like a person scrolling
  let stoppedBecause = "max_depth_reached";

  for (let page = 0; page < maxPages; page += 1) {
    const start = page * RESULTS_PER_PAGE;
    const { data, requestParams } = await fetchSerpPage({ keyword, apiKey, geo, start });
    lastRequestParams = requestParams;
    pagesFetched += 1;

    const pageOrganic = Array.isArray(data.organic_results) ? data.organic_results : [];
    if (page === 0) {
      // Ads and the Local Pack are page-1-only SERP features.
      adsCount = Array.isArray(data.ads) ? data.ads.length : 0;
      localPlaces = extractLocalPlaces(data.local_results);
    }

    for (const r of pageOrganic) {
      const url = organicResultUrl(r);
      const key = resultKey(url);
      // Google occasionally repeats a result on the next page — count it once.
      if (key && seen.has(key)) continue;
      if (allOrganic.length >= maxResults) break;
      if (key) seen.add(key);
      allOrganic.push(r);
      if (isSameSite(url, targetDomain)) {
        match = r;
        matchRank = allOrganic.length; // 1-based, across all pages
        break;
      }
    }

    if (match) { stoppedBecause = "found"; break; }
    if (allOrganic.length >= maxResults) { stoppedBecause = "max_depth_reached"; break; }
    if (pageOrganic.length === 0) { stoppedBecause = "no_more_results"; break; }
    // SerpApi only gives a "next" link when Google actually has another page.
    const hasNext = Boolean(data.serpapi_pagination?.next || data.pagination?.next);
    if (!hasNext) { stoppedBecause = "no_more_results"; break; }
  }

  // Ads are a distinct SERP section and are never read for ranking
  let localMatchIndex = -1;
  const localMatch = localPlaces.find((p, i) => {
    if (isSameSite(localResultUrl(p), targetDomain)) { localMatchIndex = i; return true; }
    return false;
  });

  const matchedUrl = match ? organicResultUrl(match) : localMatch ? localResultUrl(localMatch) : null;
  const calculatedRank = match
    ? matchRank
    : localMatch
    ? (localMatch.position ?? localMatchIndex + 1)
    : null;

  const debug = {
    keyword,
    projectWebsiteUrl: websiteUrl,
    projectLocation: location,
    normalizedHostname: targetDomain,
    geoTargeting: {
      googleDomain: geo.googleDomain,
      gl: geo.gl,
      hl: geo.hl,
      ...geo.strategy,
    },
    serpApiRequestParams: lastRequestParams,
    maxResultsChecked: maxResults,
    pagesFetched,
    stoppedBecause,
    organicResultsCount: allOrganic.length,
    localResultsCount: localPlaces.length,
    adsCount,
    matchedIn: match ? "organic" : localMatch ? "local_pack" : null,
    matchedUrl,
    matchedHostname: matchedUrl ? hostnameOf(matchedUrl) : null,
    matchedOrganicPosition: match ? matchRank : null,
    serpApiReportedPosition: match ? (match.position ?? null) : null,
    calculatedRank,
  };

  if (match) {
    return { rank: calculatedRank, matchedUrl, source: "organic", debug };
  }
  if (localMatch) {
    return { rank: calculatedRank, matchedUrl, source: "local_pack", debug };
  }
  return { rank: null, matchedUrl: null, source: null, debug };
}

module.exports = { checkKeywordRanking, hostnameOf, extractLocalPlaces };