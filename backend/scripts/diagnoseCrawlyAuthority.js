#!/usr/bin/env node
// Diagnose Website Authority → Crawly problems from the server itself.
//
// Usage (run from backend root):
//   node scripts/diagnoseCrawlyAuthority.js
//   node scripts/diagnoseCrawlyAuthority.js --url "https://shramikkrishikendra.com/"
//   node scripts/diagnoseCrawlyAuthority.js --url "<websiteUrl>" --control example.com --spam
//   node scripts/diagnoseCrawlyAuthority.js --projectId 2 --clientId 16 --spam
//     (reads THAT project's website URL from the DB — exactly what the
//      Check Authority route does — and verifies it belongs to that client)
//
// What it does (nothing is saved, the API key is never printed):
//   1. Checks CRAWLY_API_KEY is present and looks sane (prefix, length,
//      stray quotes/spaces) — only a masked summary is printed.
//   2. Calls /api/v1/domain-authority for YOUR domain and for a well-known
//      CONTROL domain (default: example.com).
//   3. With --spam, also calls /api/v1/spam-score for your domain.
//   4. With --www, also tries the www.<domain> host (tells you whether
//      Crawly indexes the site under its www host instead).
//   5. With --query-key, repeats your domain's call passing the key as the
//      ?key= query parameter (Crawly supports both) to rule out header issues.
//
// Reading the result:
//   - control OK, your domain 5xx  → Crawly fails on this specific domain
//                                    (e.g. not in its index yet). Not a bug here.
//   - control ALSO 5xx / timeout   → Crawly service is down/slow right now.
//   - 401/403                      → API key wrong/expired on this server.
//   - 429                          → daily quota used up.
// Each run uses 2–4 Crawly requests from the daily quota.

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { normalizeDomain } = require("../lib/crawlyBacklinks");
const {
  CRAWLY_DOMAIN_AUTHORITY_ENDPOINT,
  CRAWLY_SPAM_SCORE_ENDPOINT,
  authorityDomainFromWebsiteUrl,
} = require("../lib/crawlyAuthority");

const DEFAULT_URL = "https://shramikkrishikendra.com/";
const TIMEOUT_MS = 20000;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i += 1; }
  }
  return out;
}

function describeKey(raw) {
  const value = raw || "";
  const trimmed = value.trim();
  return {
    present: Boolean(trimmed),
    length: trimmed.length,
    masked: trimmed ? `${trimmed.slice(0, 12)}…${trimmed.slice(-3)}` : "(none)",
    startsWithCrawlyLive: trimmed.startsWith("crawly_live_"),
    hadSurroundingWhitespace: value !== trimmed,
    containsQuotes: /["']/.test(trimmed),
    containsSpaces: /\s/.test(trimmed),
  };
}

function snippet(text, key) {
  let s = String(text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  if (key) s = s.split(key).join("[hidden]");
  return s || "(empty body)";
}

async function probe(label, endpoint, domain, key, { queryKey = false } = {}) {
  let url = `${endpoint}?domain=${encodeURIComponent(domain)}`;
  const headers = { Accept: "application/json" };
  if (queryKey) url += `&key=${encodeURIComponent(key)}`;
  else headers.Authorization = `Bearer ${key}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    console.log(`\n■ ${label}`);
    console.log(`  endpoint     : ${endpoint.replace(/^https?:\/\/[^/]+/, "")}  domain=${domain}${queryKey ? "  (key as ?key=)" : ""}`);
    console.log(`  HTTP status  : ${res.status} ${res.statusText}`);
    console.log(`  content-type : ${res.headers.get("content-type") || "(none)"}`);
    console.log(`  time         : ${Date.now() - started} ms`);
    if (json) {
      const out = JSON.stringify(json, null, 2).split(key).join("[hidden]");
      console.log(`  JSON body    :\n${out.split("\n").slice(0, 40).map((l) => "    " + l).join("\n")}`);
    } else {
      console.log(`  body (text)  : ${snippet(text, key)}`);
    }
    return res.status;
  } catch (err) {
    console.log(`\n■ ${label}`);
    console.log(`  FAILED after ${Date.now() - started} ms: ${err.name === "AbortError" ? `timeout (${TIMEOUT_MS} ms)` : err.message}`);
    return err.name === "AbortError" ? "timeout" : "network-error";
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log("Usage: node scripts/diagnoseCrawlyAuthority.js [--url <websiteUrl> | --projectId <id> --clientId <id>] [--control <domain>] [--spam] [--www] [--query-key]");
    return;
  }

  const rawKey = process.env.CRAWLY_API_KEY;
  const keyInfo = describeKey(rawKey);
  console.log("■ CRAWLY_API_KEY (masked)");
  Object.entries(keyInfo).forEach(([k, v]) => console.log(`  ${k.padEnd(24)}: ${v}`));
  if (!keyInfo.present) {
    console.log("\n✘ CRAWLY_API_KEY is not set in backend/.env (or pm2 was not restarted with --update-env).");
    process.exit(1);
  }
  const key = rawKey.trim();

  let websiteUrl = args.url || DEFAULT_URL;
  if (args.projectId) {
    const prisma = require("../db/prisma");
    const projectId = parseInt(args.projectId, 10);
    const project = await prisma.seoProject.findUnique({ where: { id: projectId } });
    await prisma.$disconnect();
    console.log("\n■ SEO project from DB");
    if (!project) {
      console.log(`  ✘ seo_projects.id=${projectId} not found.`);
      process.exit(1);
    }
    console.log(`  id / clientId : ${project.id} / ${project.clientId}`);
    console.log(`  name          : ${project.name}`);
    console.log(`  websiteUrl    : ${JSON.stringify(project.websiteUrl)}`);
    if (args.clientId && parseInt(args.clientId, 10) !== project.clientId) {
      console.log(`  ✘ Project ${projectId} belongs to client ${project.clientId}, not ${args.clientId}. The app would answer 404.`);
      process.exit(1);
    }
    websiteUrl = project.websiteUrl;
    const routeDomain = authorityDomainFromWebsiteUrl(websiteUrl);
    console.log(`  domain sent   : ${routeDomain || "(invalid — the route would answer INVALID_WEBSITE_URL)"}`);
    if (!routeDomain) process.exit(1);
  }
  const domain = normalizeDomain(websiteUrl);
  const control = normalizeDomain(typeof args.control === "string" ? args.control : "example.com");
  if (!domain) {
    console.log(`\n✘ "${args.url}" is not a valid domain.`);
    process.exit(1);
  }

  const mine = await probe(`Your domain — domain-authority`, CRAWLY_DOMAIN_AUTHORITY_ENDPOINT, domain, key);
  const ctrl = await probe(`Control domain — domain-authority`, CRAWLY_DOMAIN_AUTHORITY_ENDPOINT, control, key);
  if (args.spam) await probe(`Your domain — spam-score`, CRAWLY_SPAM_SCORE_ENDPOINT, domain, key);
  if (args.www && !domain.startsWith("www.")) await probe(`www host — domain-authority`, CRAWLY_DOMAIN_AUTHORITY_ENDPOINT, `www.${domain}`, key);
  if (args["query-key"]) await probe(`Your domain — domain-authority (key as query param)`, CRAWLY_DOMAIN_AUTHORITY_ENDPOINT, domain, key, { queryKey: true });

  console.log("\n■ Verdict");
  const ok = (s) => s === 200;
  const is5xx = (s) => typeof s === "number" && s >= 500;
  if (ok(mine)) console.log("  ✔ Crawly works for your domain right now. Retry Check Authority in the app.");
  else if (mine === 401 || mine === 403 || ctrl === 401 || ctrl === 403) console.log("  ✘ Crawly rejected the API key. Update CRAWLY_API_KEY in backend/.env and restart pm2 with --update-env.");
  else if (mine === 429 || ctrl === 429) console.log("  ✘ Crawly daily limit reached. Try again after the daily reset.");
  else if (ok(ctrl) && (is5xx(mine) || mine === "timeout")) console.log(`  ✘ Crawly works (control OK) but fails for ${domain}. The problem is on Crawly's side for this domain (e.g. not in its index yet). Contact Crawly support with the output above.`);
  else if ((is5xx(ctrl) || ctrl === "timeout") && (is5xx(mine) || mine === "timeout")) console.log("  ✘ Crawly fails for every domain right now — their service is down or overloaded. Try again later.");
  else if (mine === "network-error" || ctrl === "network-error") console.log("  ✘ This server can't reach www.getcrawly.com (DNS/firewall/outbound HTTPS).");
  else console.log("  ? Unexpected combination — share this output.");
})();
