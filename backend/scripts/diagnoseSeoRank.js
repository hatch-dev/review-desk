#!/usr/bin/env node
// Run from the backend root: node scripts/diagnoseSeoRank.js ...
// (running it from inside scripts/ and typing "scripts/diagnoseSeoRank.js"
// again will make node look for scripts/scripts/... — cd to backend first)
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { checkKeywordRanking } = require("../lib/serpRank");

function printUsage() {
  console.log(`
Usage:
  node scripts/diagnoseSeoRank.js --projectId <id> --keyword "<keyword>"
  node scripts/diagnoseSeoRank.js --url "<websiteUrl>" --location "<location>" --keyword "<keyword>"

Options:
  --projectId   SEO project id. Loads that project's exact stored
                websiteUrl and location from the database (recommended,
                since it can never drift from what the app actually uses).
  --url         Website URL to check. Only used when --projectId is not given.
  --location    Exact location string to search from. Only used when
                --projectId is not given. Never replaced with a default.
  --keyword     Keyword to check. Required either way.

Examples:
  node scripts/diagnoseSeoRank.js --projectId 5 --keyword "electric vehicle repair"
  node scripts/diagnoseSeoRank.js --url "https://evrepaircentre.ie/" --location "Dublin, County Dublin, Ireland" --keyword "electric vehicle repair"

Environment:
  SEO_RANK_MAX_RESULTS  How many organic results to check before N/L
                         (default 100 = 10 Google pages, min 10). Paging
                         stops as soon as the site is found. Each page
                         costs 1 SerpApi search.
`);
}

// Minimal --flag value parser, no extra dependency needed.
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      out[key] = value;
      i += 1;
    }
  }
  return out;
}

async function loadProject(projectId) {
  // Required lazily so the script still runs with --url/--location only,
  // with no database connection needed for that path.
  const prisma = require("../db/prisma");
  const project = await prisma.seoProject.findUnique({ where: { id: projectId } });
  await prisma.$disconnect();
  return project;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.keyword) {
    printUsage();
    throw new Error("--keyword is required");
  }

  let websiteUrl = args.url;
  let location = args.location;
  let projectId = null;

  if (args.projectId) {
    projectId = parseInt(args.projectId, 10);
    if (Number.isNaN(projectId)) throw new Error("--projectId must be a number");
    const project = await loadProject(projectId);
    if (!project) throw new Error(`SEO project ${projectId} not found`);
    // Use the project's exact stored values. Never substitute a default
    // or guessed location here.
    websiteUrl = project.websiteUrl;
    location = project.location;
  }

  if (!websiteUrl) throw new Error("--url is required when --projectId is not given");
  if (!location) throw new Error("--location is required when --projectId is not given");

  console.log("Checking:", { projectId, keyword: args.keyword, websiteUrl, location });

  const result = await checkKeywordRanking({
    keyword: args.keyword,
    websiteUrl,
    location,
  });

  console.log("\nGeo targeting used:");
  console.log(JSON.stringify(result.debug.geoTargeting, null, 2));

  console.log("\nSerpApi request params (no API key):");
  console.log(JSON.stringify(result.debug.serpApiRequestParams, null, 2));

  console.log("\nFull debug result:");
  console.log(JSON.stringify(result.debug, null, 2));

  console.log("\nResult:");
  console.log(
    result.rank
      ? `Rank ${result.rank} (source: ${result.source}, matchedUrl: ${result.matchedUrl})`
      : "N/L (not found in organic results or local pack)"
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Diagnostic failed:", err.message);
    process.exit(1);
  });