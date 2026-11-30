const SERPAPI_LOCATIONS_ENDPOINT = "https://serpapi.com/locations.json";

// Country name (lowercase) -> ISO 3166-1 alpha-2 code used by SerpApi's gl.
const COUNTRY_TO_GL = {
  "ireland": "ie",
  "united kingdom": "uk", "uk": "uk", "great britain": "uk", "england": "uk",
  "scotland": "uk", "wales": "uk", "northern ireland": "uk",
  "united states": "us", "usa": "us", "united states of america": "us",
  "india": "in",
  "australia": "au",
  "canada": "ca",
  "germany": "de",
  "france": "fr",
  "spain": "es",
  "italy": "it",
  "netherlands": "nl",
  "new zealand": "nz",
  "south africa": "za",
  "singapore": "sg",
  "united arab emirates": "ae", "uae": "ae",
  "pakistan": "pk",
  "bangladesh": "bd",
  "sri lanka": "lk",
  "nigeria": "ng",
  "philippines": "ph",
  "malaysia": "my",
  "indonesia": "id",
  "brazil": "br",
  "mexico": "mx",
  "japan": "jp",
  "china": "cn",
  "south korea": "kr",
  "russia": "ru",
  "poland": "pl",
  "sweden": "se",
  "norway": "no",
  "denmark": "dk",
  "finland": "fi",
  "switzerland": "ch",
  "austria": "at",
  "belgium": "be",
  "portugal": "pt",
  "greece": "gr",
  "turkey": "tr",
  "israel": "il",
  "saudi arabia": "sa",
  "egypt": "eg",
  "kenya": "ke",
  "argentina": "ar",
  "chile": "cl",
  "colombia": "co",
  "peru": "pe",
};

// gl -> Google's country-specific domain.
const GL_TO_GOOGLE_DOMAIN = {
  us: "google.com", ie: "google.ie", uk: "google.co.uk", in: "google.co.in",
  au: "google.com.au", ca: "google.ca", de: "google.de", fr: "google.fr",
  es: "google.es", it: "google.it", nl: "google.nl", nz: "google.co.nz",
  za: "google.co.za", sg: "google.com.sg", ae: "google.ae", pk: "google.com.pk",
  bd: "google.com.bd", lk: "google.lk", ng: "google.com.ng", ph: "google.com.ph",
  my: "google.com.my", id: "google.co.id", br: "google.com.br", mx: "google.com.mx",
  jp: "google.co.jp", cn: "google.com", kr: "google.co.kr", ru: "google.ru",
  pl: "google.pl", se: "google.se", no: "google.no", dk: "google.dk",
  fi: "google.fi", ch: "google.ch", at: "google.at", be: "google.be",
  pt: "google.pt", gr: "google.gr", tr: "google.com.tr", il: "google.co.il",
  sa: "google.com.sa", eg: "google.com.eg", ke: "google.co.ke", ar: "google.com.ar",
  cl: "google.cl", co: "google.com.co", pe: "google.com.pe",
};

// gl -> sensible default search language. Anything not listed defaults to
// English, which is correct for most English-speaking targets (ie, uk,
// us, in, au, ca, ng, ke, za, sg, ph, pk, bd, lk, nz).
const GL_TO_HL = {
  fr: "fr", de: "de", es: "es", it: "it", pt: "pt", nl: "nl",
  se: "sv", no: "no", dk: "da", fi: "fi", pl: "pl", ru: "ru",
  tr: "tr", gr: "el", il: "he", jp: "ja", kr: "ko", cn: "zh-CN",
  br: "pt-BR", mx: "es", ar: "es", cl: "es", co: "es", pe: "es",
  sa: "ar", eg: "ar", at: "de", ch: "de", be: "nl",
};

// Looks up a country name against the map, trying the most specific
// (last comma segment, usually the country) then the whole string.
function deriveCountryCode(locationText) {
  if (!locationText) return null;
  const segments = String(locationText)
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (COUNTRY_TO_GL[segments[i]]) return COUNTRY_TO_GL[segments[i]];
  }
  const whole = String(locationText).trim().toLowerCase();
  return COUNTRY_TO_GL[whole] || null;
}

// SerpApi's Locations API uses ISO codes ("GB"), Google's gl uses "uk".
function countryCodeToGl(code) {
  const c = String(code || "").toLowerCase();
  return c === "gb" ? "uk" : c;
}

function normalizeLocationText(text) {
  return String(text || "").toLowerCase().split(",").map((p) => p.trim()).filter(Boolean).join(",");
}

// Calls SerpApi's free Locations API to find the canonical form of a
// human-typed location. Never throws: on any failure it falls back to the
// raw text, since the ranking check must not fail just because this failed.
//
// BUG THIS FIXES: the old version took whatever SerpApi returned FIRST
// (limit=1). That list is sorted by reach, so a search for "India" could
// come back as "Indiana,United States" — the rank check then silently ran
// on google.com from the USA and every Indian keyword showed N/L. Now a
// candidate is only accepted if it is in the SAME COUNTRY as the typed
// location, and an exact name match (e.g. the country "India" itself)
// always wins over a merely similar one.
async function resolveCanonicalLocation(rawLocation) {
  const result = {
    input: rawLocation,
    resolvedLocation: rawLocation,
    canonicalMatched: false,
    source: "raw_fallback",
    rejectedCandidates: [],
  };
  if (!rawLocation) return result;

  const expectedGl = deriveCountryCode(rawLocation);
  const rawNorm = normalizeLocationText(rawLocation);
  const rawFirst = rawNorm.split(",")[0];
  const isBareCountry = Boolean(expectedGl) && Boolean(COUNTRY_TO_GL[rawNorm]);

  try {
    const url = `${SERPAPI_LOCATIONS_ENDPOINT}?q=${encodeURIComponent(rawLocation)}&limit=10`;
    const res = await fetch(url);
    if (!res.ok) return result;
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) return result;

    const valid = list.filter((c) => c && c.canonical_name);
    const sameCountry = valid.filter((c) => {
      if (!expectedGl) return true; // country unknown from the text — can't filter
      const ok = countryCodeToGl(c.country_code) === expectedGl;
      if (!ok) result.rejectedCandidates.push(c.canonical_name);
      return ok;
    });

    let pick = null;
    if (isBareCountry) {
      // "India" -> the country-level location only, never a city/state.
      pick = sameCountry.find((c) => String(c.target_type || "").toLowerCase() === "country")
        || sameCountry.find((c) => normalizeLocationText(c.canonical_name) === rawNorm)
        || null;
    } else {
      pick = sameCountry.find((c) => normalizeLocationText(c.canonical_name) === rawNorm)
        || sameCountry.find((c) => String(c.name || "").toLowerCase() === rawFirst)
        || sameCountry[0]
        || null;
    }

    if (pick) {
      result.resolvedLocation = pick.canonical_name;
      result.canonicalMatched = true;
      result.source = "serpapi_locations_api";
      result.countryCode = countryCodeToGl(pick.country_code) || null;
    }
  } catch {
    // Network/parse failure resolving location — keep the raw fallback.
  }
  return result;
}

async function resolveGeoTargeting(rawLocation) {
  const locationResolution = await resolveCanonicalLocation(rawLocation);
  const gl = deriveCountryCode(rawLocation)
    || locationResolution.countryCode
    || deriveCountryCode(locationResolution.resolvedLocation);
  const googleDomain = (gl && GL_TO_GOOGLE_DOMAIN[gl]) || "google.com";
  const hl = (gl && GL_TO_HL[gl]) || "en";

  return {
    location: locationResolution.resolvedLocation,
    gl,
    googleDomain,
    hl,
    strategy: {
      inputLocation: rawLocation,
      resolvedLocation: locationResolution.resolvedLocation,
      locationSource: locationResolution.source,
      canonicalMatched: locationResolution.canonicalMatched,
      rejectedCandidates: locationResolution.rejectedCandidates,
      countryResolved: Boolean(gl),
      approach: "serpapi_location_param", // location param, not uule — never send both
    },
  };
}

module.exports = { resolveGeoTargeting, deriveCountryCode, resolveCanonicalLocation };