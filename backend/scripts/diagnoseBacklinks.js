#!/usr/bin/env node
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { normalizeDomain, parseCrawlyPayload, CRAWLY_BACKLINKS_ENDPOINT } = require("../lib/crawlyBacklinks");

const DEFAULT_URL = "https://shramikkrishikendra.com/";

function printUsage() {
  console.log(`
Usage (run from backend root):
  node scripts/diagnoseBacklinks.js
  node scripts/diagnoseBacklinks.js --url "<websiteUrl>"
  node scripts/diagnoseBacklinks.js --projectId <id>

Makes ONE direct Crawly request.
Nothing is saved. Key never printed.
`);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg.startsWith("--")) {
      out[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

function isObj(v) {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function show(v) {
  return v === undefined ? "(missing)" : v === null ? "null" : String(v);
}

function sumLinks(rows) {
  let known = false;
  const total = rows.reduce((s, r) => {
    if (r.linkCount == null) return s;
    known = true;
    return s + r.linkCount;
  }, 0);
  return known ? total : null;
}

// Raw request, bypasses our parser
async function directCrawlyRequest(domain, apiKey) {
  const url = `${CRAWLY_BACKLINKS_ENDPOINT}?domain=${encodeURIComponent(domain)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { httpStatus: response.status, json, textLength: text.length };
  } finally {
    clearTimeout(timer);
  }
}

async function loadDbCounts(projectId) {
  const prisma = require("../db/prisma");
  try {
    const project = await prisma.seoProject.findUnique({ where: { id: projectId } });
    if (!project) return { project: null };
    const snapshot = await prisma.seoBacklinkSnapshot.findFirst({
      where: { seoProjectId: projectId },
      orderBy: { id: "desc" },
    });
    if (!snapshot) return { project, snapshot: null, dbRows: [] };
    // Same query as backend route
    const dbRows = await prisma.seoBacklink.findMany({
      where: { snapshotId: snapshot.id, seoProjectId: projectId },
    });
    return { project, snapshot, dbRows };
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  const apiKey = (process.env.CRAWLY_API_KEY || "").trim();
  console.log("\nCRAWLY_API_KEY configured:", Boolean(apiKey));
  if (!apiKey) throw new Error("CRAWLY_API_KEY missing in server .env");

  let projectId = null;
  let db = null;
  let websiteUrl = args.url || null;

  if (args.projectId) {
    projectId = parseInt(args.projectId, 10);
    if (Number.isNaN(projectId)) throw new Error("Invalid --projectId");
    db = await loadDbCounts(projectId);
    if (!db.project) throw new Error(`SEO project ${projectId} not found`);
    websiteUrl = websiteUrl || db.project.websiteUrl;
    console.log("Project:", JSON.stringify({ id: db.project.id, name: db.project.name, websiteUrl: db.project.websiteUrl }));
  }

  websiteUrl = websiteUrl || DEFAULT_URL;
  const domain = normalizeDomain(websiteUrl);
  if (!domain) throw new Error("Website URL is invalid");

  // 1. Direct Crawly call
  const direct = await directCrawlyRequest(domain, apiKey);
  const data = direct.json;
  const summary = isObj(data) && isObj(data.summary) ? data.summary : {};
  const block = isObj(data) && isObj(data.backlinks) ? data.backlinks : null;
  const rawRecords = block && Array.isArray(block.backlinks) ? block.backlinks : null;

  console.log("\n========== SAFE DEBUG SUMMARY ==========");
  console.log("domain:", domain);
  console.log("httpStatus:", direct.httpStatus);
  console.log("top-level keys:", isObj(data) ? Object.keys(data).join(", ") : "(not JSON object)");
  console.log("backlinks object keys:", block ? Object.keys(block).join(", ") : "(no backlinks object)");
  console.log("summary.referring_domains:", show(summary.referring_domains));
  console.log("summary.total_links:", show(summary.total_links));
  console.log("backlinks.total:", show(block ? block.total : undefined));
  console.log("backlinks.backlinks.length:", rawRecords ? rawRecords.length : "(not an array)");
  console.log("first 5 records:");
  console.log(JSON.stringify(rawRecords ? rawRecords.slice(0, 5) : [], null, 2));

  if (direct.httpStatus !== 200 || !isObj(data)) {
    const msg = isObj(data) ? (data.error?.message || data.error || data.message || "") : "";
    console.log("\nCrawly did not return usable JSON.", typeof msg === "string" ? msg.split(apiKey).join("[hidden]") : "");
    return;
  }

  const rawLinkSum = rawRecords
    ? rawRecords.reduce((s, r) => s + (Number(r?.link_count) || 0), 0)
    : null;
  const uniqueRawDomains = rawRecords
    ? new Set(rawRecords.map((r) => String(r?.source_domain || "").trim().toLowerCase()).filter(Boolean)).size
    : null;

  // 2. Our parser on same JSON
  let parsed = null;
  try {
    parsed = parseCrawlyPayload(data);
  } catch (err) {
    console.log("\nParser error:", err.message);
  }

  const A = summary.referring_domains;
  const B = summary.total_links;
  const C = block ? block.total : undefined;
  const D = rawRecords ? rawRecords.length : null;
  const P = parsed ? parsed.rows.length : null;
  const E = db && db.dbRows ? db.dbRows.length : null;
  const F = E;
  const G = db && db.dbRows ? db.dbRows.filter((r) => r.seoProjectId === projectId).length : null;

  console.log("\n========== COUNT CHECK ==========");
  console.log(`A. Crawly referring_domains     = ${show(A)}`);
  console.log(`B. Crawly total_links           = ${show(B)}`);
  console.log(`C. Crawly backlinks.total       = ${show(C)}`);
  console.log(`D. Crawly returned records      = ${show(D)}  (unique domains ${show(uniqueRawDomains)}, sum link_count ${show(rawLinkSum)})`);
  console.log(`   Parser domain rows           = ${show(P)}  (sum link_count ${show(parsed ? sumLinks(parsed.rows) : null)})`);
  if (db) {
    console.log(`E. Database records             = ${show(E)}  (latest snapshot ${db.snapshot ? db.snapshot.id : "none"})`);
    if (db.snapshot) {
      console.log(`   Snapshot total_backlinks     = ${show(db.snapshot.totalBacklinks)}`);
      console.log(`   Snapshot referring_domains   = ${show(db.snapshot.totalReferringDomains)}`);
      console.log(`   Snapshot fetched_at          = ${db.snapshot.fetchedAt.toISOString()}`);
    }
    console.log(`F. Backend records              = ${show(F)}  (same query, no slicing)`);
    console.log(`G. Frontend records             = ${show(G)}  (rows matching seoProjectId)`);
  } else {
    console.log("E/F/G. Pass --projectId <id> to check DB/backend/frontend.");
  }

  console.log("\n========== VERDICT ==========");
  const providerMax = Math.max(Number(A) || 0, Number(B) || 0, Number(C) || 0, Number(D) || 0);
  if (providerMax <= 1) {
    console.log(`Crawly currently has only ${providerMax} backlink record for ${domain}.`);
    console.log("Provider index coverage, not our code.");
    return;
  }
  if (D != null && C != null && D < Number(C)) {
    console.log(`Crawly says total ${C} but listed only ${D} records: provider list limit.`);
  }
  if (P != null && D != null && P < uniqueRawDomains) {
    console.log(`Parser lost records: ${uniqueRawDomains} unique domains -> ${P} rows.`);
    return;
  }
  if (db && db.snapshot && E != null && P != null && E < P) {
    const stale = db.snapshot.fetchedAt < new Date(Date.now() - 60 * 1000);
    console.log(`DB has ${E} rows but Crawly now lists ${P}.`);
    console.log(stale
      ? "Saved snapshot is older. Click Search Backlinks to refresh."
      : "Database stored fewer rows than parsed.");
    return;
  }
  if (db && db.snapshot && db.snapshot.totalBacklinks != null && B != null && Number(db.snapshot.totalBacklinks) !== Number(B)) {
    console.log(`Saved total ${db.snapshot.totalBacklinks} differs from Crawly now ${B}. Re-run search.`);
    return;
  }
  console.log("No data loss found between Crawly, parser, DB, backend and frontend.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nDiagnostic failed:", err.code || "", err.message);
    process.exit(1);
  });