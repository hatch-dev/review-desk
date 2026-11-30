const { Router } = require("express");
const prisma = require("../db/prisma");
const { requireAuth, requireFullAdmin } = require("../middleware/auth");
const { clientScope, canAccessClient } = require("../lib/scope");
const { checkKeywordRanking } = require("../lib/serpRank");
const { normalizeDomain } = require("../lib/crawlyBacklinks");
// Backlinks: Keywords Everywhere (list) + Open PageRank (summary/ratings).
// Crawly is no longer called for Backlinks.
const { fetchBacklinks } = require("../lib/backlinksProvider");
const { getKeywordsEverywhereKey } = require("../lib/keywordsEverywhereBacklinks");

// ── SEO Dashboard ────────────────────────────────────────────────────────

const router = Router();
router.use(requireAuth, requireFullAdmin);

function mapSeoClient(assoc) {
  const c = assoc.client;
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    company: c.company || "",
    logo: c.logo || "",
    createdAt: c.createdAt,
    seoAddedAt: assoc.createdAt,
    seoProjectsCount: c._count?.seoProjects ?? 0,
  };
}

function mapSeoProject(p) {
  return {
    id: p.id,
    name: p.name,
    websiteUrl: p.websiteUrl,
    location: p.location,
    status: p.status,
    progress: p.progress ?? null,
    clientId: p.clientId,
    createdAt: p.createdAt,
  };
}


function normalizeWebsiteUrl(raw) {
  const value = (raw || "").trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    return new URL(withScheme).toString();
  } catch {
    return null;
  }
}

function mapKeyword(k) {
  return {
    id: k.id,
    seoProjectId: k.seoProjectId,
    keyword: k.keyword,
    rank: k.rank ?? null,
    searchVolume: k.searchVolume ?? null,
    url: k.url || "",
    createdAt: k.createdAt,
    updatedAt: k.updatedAt,
  };
}

function mapBacklink(b) {
  return {
    id: b.id,
    seoProjectId: b.seoProjectId,
    snapshotId: b.snapshotId,
    sourceDomain: b.sourceDomain,
    linkCount: b.linkCount ?? null,
    domainRating: b.domainRating ?? null,
    pageRankRank: b.pageRankRank ?? null,
    harmonicRank: b.harmonicRank ?? null,
    isSuspicious: b.isSuspicious ?? null,
    isToxic: b.isToxic ?? null,
    createdAt: b.createdAt,
  };
}

function sortBacklinkRows(rows) {
  return [...rows].sort((a, b) => {
    const lc = (b.linkCount ?? -1) - (a.linkCount ?? -1);
    if (lc !== 0) return lc;
    const ar = a.pageRankRank ?? Number.MAX_SAFE_INTEGER;
    const br = b.pageRankRank ?? Number.MAX_SAFE_INTEGER;
    if (ar !== br) return ar - br;
    return a.sourceDomain.localeCompare(b.sourceDomain);
  });
}

function isCompleteBacklinkList(s) {
  return s.listedReferringDomains != null && s.returnedDomains >= s.listedReferringDomains;
}

function numberChange(current, previous) {
  return current != null && previous != null ? current - previous : null;
}

function roundChange(value) {
  return value == null ? null : Math.round(value * 100) / 100;
}

function mapBacklinkSnapshot(s) {
  return {
    id: s.id,
    seoProjectId: s.seoProjectId,
    domain: s.domain,
    websiteUrl: s.websiteUrl,
    totalBacklinks: s.totalBacklinks ?? null,
    totalReferringDomains: s.totalReferringDomains ?? null,
    listedReferringDomains: s.listedReferringDomains ?? null,
    returnedDomains: s.returnedDomains ?? 0,
    listLimit: s.listLimit ?? null,
    listOffset: s.listOffset ?? null,
    isCompleteList: isCompleteBacklinkList(s),
    authorityScore: s.authorityScore ?? null,
    harmonicRank: s.harmonicRank ?? null,
    pageRankRank: s.pageRankRank ?? null,
    hostCount: s.hostCount ?? null,
    source: s.source || "crawly",
    warning: userFacingBacklinkWarning(s.warning),
    fetchedAt: s.fetchedAt,
  };
}

// Older snapshots stored "<ENV>_API_KEY is not set" notes — server config
// details that users shouldn't see. Strip those sentences on the way out.
function userFacingBacklinkWarning(warning) {
  if (!warning) return null;
  const kept = String(warning)
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !/_API_KEY is not set/.test(sentence))
    .join(" ")
    .trim();
  return kept || null;
}

// Crawly snapshots and Keywords Everywhere / Open PageRank snapshots use
// different scales and indexes — comparing them would show fake changes.
function backlinkProviderFamily(s) {
  return !s || !s.source || s.source === "crawly" ? "crawly" : "ke_opr";
}

function compareBacklinkSnapshots(current, currentRows, previous, previousRows) {
  if (!previous) {
    const unavailable = { available: false, reason: "first_search", count: null };
    return {
      hasPrevious: false,
      previousSnapshotId: null,
      previousFetchedAt: null,
      previousTotalBacklinks: null,
      previousReferringDomains: null,
      previousAuthorityScore: null,
      backlinksChange: null,
      referringDomainsChange: null,
      authorityScoreChange: null,
      newDomains: { ...unavailable, domains: new Set() },
      lostDomains: { ...unavailable, rows: [] },
      previousByDomain: new Map(),
    };
  }

  if (backlinkProviderFamily(current) !== backlinkProviderFamily(previous)) {
    const unavailable = { available: false, reason: "provider_changed", count: null };
    return {
      hasPrevious: true,
      previousSnapshotId: previous.id,
      previousFetchedAt: previous.fetchedAt,
      previousTotalBacklinks: previous.totalBacklinks ?? null,
      previousReferringDomains: previous.totalReferringDomains ?? null,
      previousAuthorityScore: previous.authorityScore ?? null,
      backlinksChange: null,
      referringDomainsChange: null,
      authorityScoreChange: null,
      newDomains: { ...unavailable, domains: new Set() },
      lostDomains: { ...unavailable, rows: [] },
      previousByDomain: new Map(),
    };
  }

  const previousByDomain = new Map(previousRows.map((r) => [r.sourceDomain, r]));
  const currentDomains = new Set(currentRows.map((r) => r.sourceDomain));

  const newAvailable = isCompleteBacklinkList(previous);
  const lostAvailable = isCompleteBacklinkList(current);

  const newDomains = newAvailable
    ? new Set(currentRows.filter((r) => !previousByDomain.has(r.sourceDomain)).map((r) => r.sourceDomain))
    : new Set();
  const lostRows = lostAvailable
    ? previousRows.filter((r) => !currentDomains.has(r.sourceDomain))
    : [];

  return {
    hasPrevious: true,
    previousSnapshotId: previous.id,
    previousFetchedAt: previous.fetchedAt,
    previousTotalBacklinks: previous.totalBacklinks ?? null,
    previousReferringDomains: previous.totalReferringDomains ?? null,
    previousAuthorityScore: previous.authorityScore ?? null,
    backlinksChange: numberChange(current.totalBacklinks, previous.totalBacklinks),
    referringDomainsChange: numberChange(current.totalReferringDomains, previous.totalReferringDomains),
    authorityScoreChange: roundChange(numberChange(current.authorityScore, previous.authorityScore)),
    newDomains: {
      available: newAvailable,
      reason: newAvailable ? null : "previous_list_incomplete",
      count: newAvailable ? newDomains.size : null,
      domains: newDomains,
    },
    lostDomains: {
      available: lostAvailable,
      reason: lostAvailable ? null : "current_list_incomplete",
      count: lostAvailable ? lostRows.length : null,
      rows: lostRows,
    },
    previousByDomain,
  };
}

function mapBacklinkSnapshotDetail(current, currentRows, previous, previousRows) {
  const cmp = compareBacklinkSnapshots(current, currentRows, previous, previousRows);
  const backlinks = sortBacklinkRows(currentRows).map((r) => {
    const before = cmp.previousByDomain.get(r.sourceDomain);
    return {
      ...mapBacklink(r),
      isNew: cmp.newDomains.available ? cmp.newDomains.domains.has(r.sourceDomain) : null,
      previousLinkCount: before ? before.linkCount ?? null : null,
      linkCountChange: before ? numberChange(r.linkCount, before.linkCount) : null,
    };
  });
  const lostBacklinks = sortBacklinkRows(cmp.lostDomains.rows).map((r) => ({
    ...mapBacklink(r),
    isLost: true,
  }));

  return {
    ...mapBacklinkSnapshot(current),
    backlinks,
    lostBacklinks,
    comparison: {
      hasPrevious: cmp.hasPrevious,
      previousSnapshotId: cmp.previousSnapshotId,
      previousFetchedAt: cmp.previousFetchedAt,
      previousTotalBacklinks: cmp.previousTotalBacklinks,
      previousReferringDomains: cmp.previousReferringDomains,
      previousAuthorityScore: cmp.previousAuthorityScore,
      backlinksChange: cmp.backlinksChange,
      referringDomainsChange: cmp.referringDomainsChange,
      authorityScoreChange: cmp.authorityScoreChange,
      newDomains: { available: cmp.newDomains.available, reason: cmp.newDomains.reason, count: cmp.newDomains.count },
      lostDomains: { available: cmp.lostDomains.available, reason: cmp.lostDomains.reason, count: cmp.lostDomains.count },
    },
  };
}

async function loadBacklinkSnapshotDetail(seoProjectId, snapshot) {
  const [rows, previous] = await Promise.all([
    prisma.seoBacklink.findMany({ where: { snapshotId: snapshot.id, seoProjectId } }),
    prisma.seoBacklinkSnapshot.findFirst({
      where: { seoProjectId, id: { lt: snapshot.id } },
      orderBy: { id: "desc" },
    }),
  ]);
  const previousRows = previous
    ? await prisma.seoBacklink.findMany({ where: { snapshotId: previous.id, seoProjectId } })
    : [];
  return mapBacklinkSnapshotDetail(snapshot, rows, previous, previousRows);
}

function mapTask(t) {
  return {
    id: t.id,
    seoProjectId: t.seoProjectId,
    title: t.title,
    status: t.status,
    dueDate: t.dueDate,
    createdAt: t.createdAt,
  };
}

function mapTodo(t) {
  return {
    id: t.id,
    seoProjectId: t.seoProjectId,
    title: t.title,
    completed: t.completed,
    createdAt: t.createdAt,
  };
}


function applyPeriod(where, field, period) {
  if (!period) return where;
  const now = new Date();
  let from = null;
  if (period === "today") {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (period === "thisWeek") {
    const day = now.getDay();
    from = new Date(now);
    from.setDate(now.getDate() - day);
    from.setHours(0, 0, 0, 0);
  } else if (period === "thisMonth") {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (period === "thisYear") {
    from = new Date(now.getFullYear(), 0, 1);
  }
  if (!from) return where;
  return { ...where, [field]: { gte: from } };
}


async function getSeoScopedClient(user, clientId) {
  if (!clientId || Number.isNaN(clientId)) return null;
  const assoc = await prisma.seoDashboardClient.findFirst({
    where: { clientId, client: clientScope(user) },
    include: { client: { include: { _count: { select: { seoProjects: true } } } } },
  });
  return assoc || null;
}


async function getSeoScopedProject(user, projectId, expectedClientId = null) {
  if (!projectId || Number.isNaN(projectId)) return null;
  const project = await prisma.seoProject.findUnique({ where: { id: projectId } });
  if (!project) return null;
  if (expectedClientId != null && project.clientId !== expectedClientId) return null;
  const assoc = await getSeoScopedClient(user, project.clientId);
  if (!assoc) return null;
  return project;
}


router.get("/clients", async (req, res) => {
  try {
    const assocs = await prisma.seoDashboardClient.findMany({
      where: { client: clientScope(req.user) },
      include: { client: { include: { _count: { select: { seoProjects: true } } } } },
      orderBy: { client: { name: "asc" } },
    });
    res.json(assocs.map(mapSeoClient));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.post("/clients", async (req, res) => {
  try {
    const clientIds = [...new Set((Array.isArray(req.body.clientIds) ? req.body.clientIds : [req.body.clientIds])
      .map((x) => parseInt(x, 10))
      .filter((x) => !Number.isNaN(x)))];
    if (!clientIds.length) return res.status(400).json({ error: "clientIds required" });

    for (const clientId of clientIds) {
      const allowed = await canAccessClient(prisma, req.user, clientId);
      if (!allowed) return res.status(404).json({ error: `Client ${clientId} not found` });
    }

    for (const clientId of clientIds) {
      await prisma.seoDashboardClient.upsert({
        where: { clientId },
        update: {},
        create: { clientId },
      });
    }

    const assocs = await prisma.seoDashboardClient.findMany({
      where: { client: clientScope(req.user) },
      include: { client: { include: { _count: { select: { seoProjects: true } } } } },
      orderBy: { client: { name: "asc" } },
    });
    res.json(assocs.map(mapSeoClient));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.get("/clients/:clientId", async (req, res) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const assoc = await getSeoScopedClient(req.user, clientId);
    if (!assoc) return res.status(404).json({ error: "SEO client not found" });
    res.json(mapSeoClient(assoc));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.get("/clients/:clientId/projects", async (req, res) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const assoc = await getSeoScopedClient(req.user, clientId);
    if (!assoc) return res.status(404).json({ error: "SEO client not found" });

    const projects = await prisma.seoProject.findMany({
      where: { clientId },
      orderBy: { createdAt: "desc" },
    });
    res.json(projects.map(mapSeoProject));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.get("/clients/:clientId/projects/:projectId", async (req, res) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const projectId = parseInt(req.params.projectId, 10);
    const project = await getSeoScopedProject(req.user, projectId, clientId);
    if (!project) return res.status(404).json({ error: "SEO project not found" });
    res.json(mapSeoProject(project));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});



router.get("/projects", async (req, res) => {
  try {
    const projects = await prisma.seoProject.findMany({
      where: { client: { seoDashboardClient: { isNot: null }, ...clientScope(req.user) } },
      orderBy: { createdAt: "desc" },
    });
    res.json(projects.map(mapSeoProject));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.post("/projects", async (req, res) => {
  try {
    const clientId = parseInt(req.body.clientId, 10);
    const name = (req.body.name || "").trim();
    if (!name) return res.status(400).json({ error: "name required" });

    const websiteUrl = normalizeWebsiteUrl(req.body.websiteUrl);
    if (!websiteUrl) return res.status(400).json({ error: "A valid website URL is required" });

    const location = (req.body.location || "").trim();
    if (!location) return res.status(400).json({ error: "location required" });

    const assoc = await getSeoScopedClient(req.user, clientId);
    if (!assoc) return res.status(404).json({ error: "SEO client not found" });

    const status = ["Active", "OnHold", "Completed"].includes(req.body.status) ? req.body.status : "Active";
    const project = await prisma.seoProject.create({
      data: { name, websiteUrl, location, status, clientId },
    });
    res.status(201).json(mapSeoProject(project));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.patch("/projects/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await getSeoScopedProject(req.user, id);
    if (!existing) return res.status(404).json({ error: "SEO project not found" });

    const data = {};
    if (typeof req.body.name === "string" && req.body.name.trim()) data.name = req.body.name.trim();
    if (req.body.websiteUrl !== undefined) {
      const websiteUrl = normalizeWebsiteUrl(req.body.websiteUrl);
      if (!websiteUrl) return res.status(400).json({ error: "A valid website URL is required" });
      data.websiteUrl = websiteUrl;
    }
    if (req.body.location !== undefined) {
      const location = (req.body.location || "").trim();
      if (!location) return res.status(400).json({ error: "location required" });
      data.location = location;
    }
    if (["Active", "OnHold", "Completed"].includes(req.body.status)) data.status = req.body.status;
    if (req.body.progress !== undefined) {
      const p = parseInt(req.body.progress, 10);
      data.progress = Number.isNaN(p) ? null : Math.max(0, Math.min(100, p));
    }

    const project = await prisma.seoProject.update({ where: { id }, data });
    res.json(mapSeoProject(project));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/projects/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await getSeoScopedProject(req.user, id);
    if (!existing) return res.status(404).json({ error: "SEO project not found" });
    await prisma.seoProject.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


function registerProjectScopedResource(path, {
  model, mapRow, buildCreateData, buildUpdateData, dateField = "createdAt",
}) {
 
  router.get(`/${path}`, async (req, res) => {
    try {
      const seoProjectId = parseInt(req.query.seoProjectId, 10);
      if (!seoProjectId || Number.isNaN(seoProjectId)) return res.json([]);
      const project = await getSeoScopedProject(req.user, seoProjectId);
      if (!project) return res.status(404).json({ error: "SEO project not found" });

      const where = applyPeriod({ seoProjectId }, dateField, req.query.period);
      const rows = await model.findMany({ where, orderBy: { [dateField]: "desc" } });
      res.json(rows.map(mapRow));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.get(`/${path}/:id`, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const row = await model.findUnique({ where: { id } });
      if (!row) return res.status(404).json({ error: "Not found" });
      const project = await getSeoScopedProject(req.user, row.seoProjectId);
      if (!project) return res.status(404).json({ error: "Not found" });
      res.json(mapRow(row));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.post(`/${path}`, async (req, res) => {
    try {
      const seoProjectId = parseInt(req.body.seoProjectId, 10);
      const project = await getSeoScopedProject(req.user, seoProjectId);
      if (!project) return res.status(404).json({ error: "SEO project not found" });

      const data = buildCreateData(req.body, seoProjectId);
      if (data.error) return res.status(400).json({ error: data.error });
      const row = await model.create({ data });
      res.status(201).json(mapRow(row));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.patch(`/${path}/:id`, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const existing = await model.findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: "Not found" });
      const project = await getSeoScopedProject(req.user, existing.seoProjectId);
      if (!project) return res.status(404).json({ error: "Not found" });

      const row = await model.update({ where: { id }, data: buildUpdateData(req.body) });
      res.json(mapRow(row));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.delete(`/${path}/:id`, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const existing = await model.findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: "Not found" });
      const project = await getSeoScopedProject(req.user, existing.seoProjectId);
      if (!project) return res.status(404).json({ error: "Not found" });

      await model.delete({ where: { id } });
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Server error" });
    }
  });
}


router.post("/keywords/search", async (req, res) => {
  try {
    const seoProjectId = parseInt(req.body.seoProjectId, 10);
    const project = await getSeoScopedProject(req.user, seoProjectId);
    if (!project) return res.status(404).json({ error: "SEO project not found" });

    const keyword = (req.body.keyword || "").trim();
    if (!keyword) return res.status(400).json({ error: "keyword required" });
    if (!project.websiteUrl) return res.status(400).json({ error: "This project has no website URL set" });
    if (!project.location) return res.status(400).json({ error: "This project has no location set" });

    const { rank, matchedUrl, source, debug } = await checkKeywordRanking({
      keyword,
      websiteUrl: project.websiteUrl,
      location: project.location,
    });

    // Safe debug line: no API key, just what was checked and what matched.
    console.log("[seo-rank]", JSON.stringify({ seoProjectId, source, ...debug }));

    const row = await prisma.seoKeyword.create({
      data: { seoProjectId, keyword, rank, url: matchedUrl },
    });
    res.status(201).json(mapKeyword(row));
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || "Server error" });
  }
});

registerProjectScopedResource("keywords", {
  model: prisma.seoKeyword,
  mapRow: mapKeyword,
  buildCreateData: (body, seoProjectId) => {
    const keyword = (body.keyword || "").trim();
    if (!keyword) return { error: "keyword required" };
    return {
      seoProjectId,
      keyword,
      rank: body.rank !== undefined && body.rank !== "" ? parseInt(body.rank, 10) : null,
      searchVolume: body.searchVolume !== undefined && body.searchVolume !== "" ? parseInt(body.searchVolume, 10) : null,
      url: body.url?.trim() || null,
    };
  },
  buildUpdateData: (body) => {
    const data = {};
    if (typeof body.keyword === "string" && body.keyword.trim()) data.keyword = body.keyword.trim();
    if (body.rank !== undefined) data.rank = body.rank === "" ? null : parseInt(body.rank, 10);
    if (body.searchVolume !== undefined) data.searchVolume = body.searchVolume === "" ? null : parseInt(body.searchVolume, 10);
    if (body.url !== undefined) data.url = body.url?.trim() || null;
    return data;
  },
});

const BACKLINK_HISTORY_LIMIT = 50;
// Keywords Everywhere charges credits per backlink, so a repeat search for
// the same project within this window returns the saved result instead.
const BACKLINK_COOLDOWN_MINUTES = (() => {
  const n = parseInt(process.env.BACKLINKS_COOLDOWN_MINUTES || "", 10);
  return Number.isFinite(n) && n >= 0 ? n : 10;
})();

async function resolveBacklinkProject(req, source) {
  const seoProjectId = parseInt(source.seoProjectId, 10);
  const clientId = source.clientId !== undefined && source.clientId !== "" ? parseInt(source.clientId, 10) : null;
  if (clientId !== null && Number.isNaN(clientId)) return null;
  return getSeoScopedProject(req.user, seoProjectId, clientId);
}

router.post("/backlinks/search", async (req, res) => {
  try {
    const project = await resolveBacklinkProject(req, req.body || {});
    if (!project) return res.status(404).json({ error: "SEO project not found", code: "PROJECT_NOT_FOUND" });
    if (!project.websiteUrl) {
      return res.status(400).json({ error: "This project has no website URL set", code: "MISSING_WEBSITE_URL" });
    }

    const domain = normalizeDomain(project.websiteUrl);
    if (!domain) {
      return res.status(400).json({ error: "This project's website URL is invalid", code: "INVALID_WEBSITE_URL" });
    }

    console.log("[seo-backlinks] search", JSON.stringify({ seoProjectId: project.id, clientId: project.clientId, domain }));

    if (BACKLINK_COOLDOWN_MINUTES > 0) {
      const recent = await prisma.seoBacklinkSnapshot.findFirst({
        where: {
          seoProjectId: project.id,
          domain,
          source: { not: "crawly" },
          fetchedAt: { gte: new Date(Date.now() - BACKLINK_COOLDOWN_MINUTES * 60000) },
        },
        orderBy: { id: "desc" },
      });
      // A summary-only result (no list) doesn't block a new search once
      // the Keywords Everywhere key has been configured.
      const listNowAvailable = recent && recent.source === "openpagerank" && Boolean(getKeywordsEverywhereKey());
      if (recent && !listNowAvailable) {
        const detail = await loadBacklinkSnapshotDetail(project.id, recent);
        return res.json({
          ...detail,
          cooldown: true,
          notice: `This website was searched less than ${BACKLINK_COOLDOWN_MINUTES} minutes ago, so the saved result is shown instead of spending more API credits.`,
        });
      }
    }

    const result = await fetchBacklinks(domain);

    const snapshot = await prisma.$transaction(async (tx) => {
      const created = await tx.seoBacklinkSnapshot.create({
        data: {
          seoProjectId: project.id,
          domain,
          websiteUrl: project.websiteUrl,
          totalBacklinks: result.totalBacklinks,
          totalReferringDomains: result.totalReferringDomains,
          listedReferringDomains: result.listedReferringDomains,
          returnedDomains: result.rows.length,
          listLimit: result.listLimit,
          listOffset: result.listOffset,
          authorityScore: result.authorityScore,
          harmonicRank: result.harmonicRank,
          pageRankRank: result.pageRankRank,
          hostCount: result.hostCount,
          rawResponse: result.raw,
          source: result.source,
          warning: result.warning ? String(result.warning).slice(0, 1000) : null,
        },
      });
      if (result.rows.length) {
        await tx.seoBacklink.createMany({
          data: result.rows.map((r) => ({
            seoProjectId: project.id,
            snapshotId: created.id,
            sourceDomain: r.sourceDomain,
            linkCount: r.linkCount,
            domainRating: r.domainRating,
            pageRankRank: r.pageRankRank,
            harmonicRank: r.harmonicRank,
            isSuspicious: r.isSuspicious,
            isToxic: r.isToxic,
          })),
        });
      }
      return created;
    });

    const detail = await loadBacklinkSnapshotDetail(project.id, snapshot);
    // Full count trail: provider's own total vs. what we retrieved, saved,
    // and are about to hand back to the frontend. If these don't match,
    // the mismatch is visible right here instead of being guessed at.
    console.log("[seo-backlinks] count check", JSON.stringify({
      seoProjectId: project.id,
      snapshotId: snapshot.id,
      source: result.source,
      reportedTotalLinks: result.totalBacklinks,
      reportedReferringDomains: result.totalReferringDomains,
      listedTotal: result.listedReferringDomains,
      recordsRetrieved: result.rows.length,
      recordsSavedToDb: detail.backlinks.length,
      recordsReturnedToFrontend: detail.backlinks.length,
      previousSnapshotId: detail.comparison.previousSnapshotId,
    }));
    res.status(201).json(detail);
  } catch (err) {
    console.error("[seo-backlinks] search failed:", err.code || "", err.message);
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
    res.status(500).json({ error: "Could not save backlink results.", code: "SERVER_ERROR" });
  }
});

router.get("/backlinks/latest", async (req, res) => {
  try {
    const project = await resolveBacklinkProject(req, req.query);
    if (!project) return res.status(404).json({ error: "SEO project not found" });

    const snapshot = await prisma.seoBacklinkSnapshot.findFirst({
      where: { seoProjectId: project.id },
      orderBy: { id: "desc" },
    });
    if (!snapshot) return res.json(null);

    res.json(await loadBacklinkSnapshotDetail(project.id, snapshot));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

async function buildBacklinkHistory(seoProjectId) {
  const snapshots = await prisma.seoBacklinkSnapshot.findMany({
    where: { seoProjectId },
    orderBy: { id: "desc" },
    take: BACKLINK_HISTORY_LIMIT + 1,
  });
  if (!snapshots.length) return [];

  const rows = await prisma.seoBacklink.findMany({
    where: { seoProjectId, snapshotId: { in: snapshots.map((s) => s.id) } },
    select: { snapshotId: true, sourceDomain: true, linkCount: true },
  });
  const rowsBySnapshot = new Map(snapshots.map((s) => [s.id, []]));
  rows.forEach((r) => rowsBySnapshot.get(r.snapshotId)?.push(r));

  return snapshots.slice(0, BACKLINK_HISTORY_LIMIT).map((s, index) => {
    const previous = snapshots[index + 1] || null;
    const cmp = compareBacklinkSnapshots(
      s,
      rowsBySnapshot.get(s.id) || [],
      previous,
      previous ? rowsBySnapshot.get(previous.id) || [] : []
    );
    return {
      ...mapBacklinkSnapshot(s),
      previousSnapshotId: cmp.previousSnapshotId,
      backlinksChange: cmp.backlinksChange,
      referringDomainsChange: cmp.referringDomainsChange,
      authorityScoreChange: cmp.authorityScoreChange,
      newCount: cmp.newDomains.count,
      lostCount: cmp.lostDomains.count,
    };
  });
}

router.get("/backlinks/snapshots", async (req, res) => {
  try {
    const project = await resolveBacklinkProject(req, req.query);
    if (!project) return res.status(404).json({ error: "SEO project not found" });
    res.json(await buildBacklinkHistory(project.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/backlinks/report", async (req, res) => {
  try {
    const project = await resolveBacklinkProject(req, req.query);
    if (!project) return res.status(404).json({ error: "SEO project not found" });
    const assoc = await getSeoScopedClient(req.user, project.clientId);
    if (!assoc) return res.status(404).json({ error: "SEO client not found" });

    const snapshot = await prisma.seoBacklinkSnapshot.findFirst({
      where: { seoProjectId: project.id },
      orderBy: { id: "desc" },
    });
    const [latest, history] = await Promise.all([
      snapshot ? loadBacklinkSnapshotDetail(project.id, snapshot) : null,
      buildBacklinkHistory(project.id),
    ]);

    res.json({
      client: { id: assoc.client.id, name: assoc.client.name, company: assoc.client.company || "" },
      project: mapSeoProject(project),
      latest,
      history,
      generatedAt: new Date(),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/backlinks", async (req, res) => {
  try {
    const seoProjectId = parseInt(req.query.seoProjectId, 10);
    if (!seoProjectId || Number.isNaN(seoProjectId)) return res.json([]);
    const project = await getSeoScopedProject(req.user, seoProjectId);
    if (!project) return res.status(404).json({ error: "SEO project not found" });

    const where = applyPeriod({ seoProjectId }, "fetchedAt", req.query.period);
    const snapshot = await prisma.seoBacklinkSnapshot.findFirst({
      where,
      orderBy: { id: "desc" },
    });
    if (!snapshot) return res.json([]);

    const rows = await prisma.seoBacklink.findMany({
      where: { snapshotId: snapshot.id, seoProjectId },
    });
    res.json(sortBacklinkRows(rows).map(mapBacklink));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/backlinks/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id || Number.isNaN(id)) return res.status(404).json({ error: "Not found" });
    const row = await prisma.seoBacklink.findUnique({ where: { id } });
    if (!row) return res.status(404).json({ error: "Not found" });
    const project = await getSeoScopedProject(req.user, row.seoProjectId);
    if (!project) return res.status(404).json({ error: "Not found" });
    res.json(mapBacklink(row));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

registerProjectScopedResource("tasks", {
  model: prisma.seoTask,
  mapRow: mapTask,
  buildCreateData: (body, seoProjectId) => {
    const title = (body.title || "").trim();
    if (!title) return { error: "title required" };
    return {
      seoProjectId,
      title,
      status: body.status?.trim() || "Open",
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
    };
  },
  buildUpdateData: (body) => {
    const data = {};
    if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
    if (typeof body.status === "string" && body.status.trim()) data.status = body.status.trim();
    if (body.dueDate !== undefined) data.dueDate = body.dueDate ? new Date(body.dueDate) : null;
    return data;
  },
});

registerProjectScopedResource("todos", {
  model: prisma.seoTodo,
  mapRow: mapTodo,
  buildCreateData: (body, seoProjectId) => {
    const title = (body.title || "").trim();
    if (!title) return { error: "title required" };
    return { seoProjectId, title, completed: !!body.completed };
  },
  buildUpdateData: (body) => {
    const data = {};
    if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
    if (body.completed !== undefined) data.completed = !!body.completed;
    return data;
  },
});

// for seo content section
require("../lib/seoContentRoutes")(router, { prisma, getSeoScopedProject });
// for technical seo section
require("../lib/seoTechnicalRoutes")(router, { prisma, getSeoScopedProject });
// for seo analytics section
require("../lib/seoAnalyticsRoutes")(router, { prisma, getSeoScopedProject });
// for google search console section
require("../lib/seoSearchConsoleRoutes")(router, { prisma, getSeoScopedProject });
// for seo documents section
require("../lib/seoDocumentRoutes")(router, { prisma, getSeoScopedProject });
// for website authority section (Crawly domain-authority + spam-score)
require("../lib/seoWebsiteAuthorityRoutes")(router, { prisma, getSeoScopedProject });

module.exports = router;