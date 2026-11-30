// SEO Project → Website Authority.
//
// Isolation: every request goes through getSeoScopedProject(user, projectId,
// clientId) — the same helper Keywords / Backlinks / Content / Documents use:
//   - the authenticated admin manages the client,
//   - the client is in the SEO Dashboard,
//   - the project exists and belongs to that exact client.
// The domain sent to Crawly is derived ONLY from that verified project's own
// websiteUrl (never from request input, never from a global/cached value),
// and every authority record is read/written by that verified project.id.
// Unknown and not-yours both answer 404.
//
// Providers: Crawly first; if it fails and OPEN_PAGERANK_API_KEY is set,
// Open PageRank is used instead (WEBSITE_AUTHORITY_PROVIDER can force one).
// Every row records its `source`; nothing is ever mixed or invented.
//
// Crawly quota protection (free tier has a daily limit):
//   - a check costs exactly 2 Crawly requests (domain-authority + spam-score),
//   - GET /latest never calls Crawly (reads stored data only),
//   - one in-flight check per project (duplicate clicks → 409),
//   - a recent successful check for the same project+domain is reused
//     instead of calling Crawly again (cooldown),
//   - after Crawly answers 429, further checks are blocked for a while
//     instead of burning more requests.

const { fetchCrawlyAuthority, authorityDomainFromWebsiteUrl } = require("./crawlyAuthority");
const { fetchOpenPageRank, getOpenPageRankKey } = require("./openPageRank");

function authorityProvider() {
  const v = String(process.env.WEBSITE_AUTHORITY_PROVIDER || "auto").trim().toLowerCase();
  return ["auto", "crawly", "openpagerank"].includes(v) ? v : "auto";
}

const HISTORY_LIMIT = 10;
const DEFAULT_COOLDOWN_MINUTES = 10;
const RATE_LIMIT_BACKOFF_MS = 30 * 60 * 1000;

function cooldownMinutes() {
  const raw = process.env.CRAWLY_AUTHORITY_COOLDOWN_MINUTES;
  if (raw === undefined || raw === "") return DEFAULT_COOLDOWN_MINUTES;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_COOLDOWN_MINUTES;
}

function toInt(value) {
  const n = typeof value === "number" ? value : parseInt(value, 10);
  return Number.isInteger(n) && n > 0 && String(n) === String(value).trim() ? n : null;
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function sendError(res, err, label) {
  if (err && err.status) {
    const body = { error: err.message, code: err.code || null };
    // Which Crawly request failed and what Crawly answered (no API key).
    if (err.endpoint) body.endpoint = err.endpoint;
    if (err.upstreamStatus !== undefined) body.crawlyStatus = err.upstreamStatus;
    if (Array.isArray(err.trace)) body.crawlyTrace = err.trace;
    return res.status(err.status).json(body);
  }
  console.error(`[seo-authority] ${label}:`, err && err.name ? err.name : "Error", err && err.message ? err.message : "");
  return res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
}

// Response shape for one stored check. Raw Crawly payloads stay server-side.
function mapCheck(r) {
  return {
    id: r.id,
    seoProjectId: r.seoProjectId,
    domain: r.domain,
    websiteUrl: r.websiteUrl,
    authorityScore: r.authorityScore ?? null,
    authorityScoreSource: r.authorityScoreSource ?? null,
    referringDomains: r.referringDomains ?? null,
    totalBacklinks: r.totalBacklinks ?? null,
    harmonicRank: r.harmonicRank ?? null,
    pageRankRank: r.pageRankRank ?? null,
    hostCount: r.hostCount ?? null,
    spamScore: r.spamScore ?? null,
    spamRisk: r.spamRisk ?? null,
    spamStatus: r.spamStatus,
    spamError: r.spamError ?? null,
    source: r.source || "crawly",
    openPageRank: r.openPageRank ?? null,
    oprRank: r.oprRank ?? null,
    oprFound: r.oprFound ?? null,
    dataAsOf: r.dataAsOf ?? null,
    fallbackReason: r.fallbackReason ?? null,
    checkedAt: r.checkedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

module.exports = function registerSeoWebsiteAuthorityRoutes(router, { prisma, getSeoScopedProject }) {
  // Per-process guards. (With several server instances the DB cooldown
  // below still prevents most duplicate Crawly calls.)
  const inFlightByProject = new Map();
  let rateLimitedUntil = 0;

  function crawlyRowData(result) {
    return {
      source: "crawly",
      authorityScore: result.authorityScore,
      authorityScoreSource: result.authorityScoreSource,
      referringDomains: result.referringDomains,
      totalBacklinks: result.totalBacklinks,
      harmonicRank: result.harmonicRank,
      pageRankRank: result.pageRankRank,
      hostCount: result.hostCount,
      spamScore: result.spamScore,
      spamRisk: result.spamRisk,
      spamStatus: result.spamStatus,
      spamError: result.spamError,
      rawAuthorityResponse: result.rawAuthority ?? undefined,
      rawSpamResponse: result.rawSpam ?? undefined,
    };
  }

  // Open PageRank row: only what OPR provides. No spam score / backlinks
  // (null → "N/A"); spamStatus "unsupported" so the UI says so honestly.
  function oprRowData(opr, fallbackReason) {
    return {
      source: "openpagerank",
      openPageRank: opr.openPageRank,
      oprRank: opr.oprRank,
      oprFound: opr.found,
      referringDomains: opr.referringDomains,
      dataAsOf: opr.dataAsOf,
      spamStatus: "unsupported",
      fallbackReason: fallbackReason ? String(fallbackReason).slice(0, 300) : null,
      rawAuthorityResponse: opr.raw ?? undefined,
    };
  }

  function describeCrawlyFailure(err) {
    if (!err) return null;
    if (err.code === "CRAWLY_NOT_CONFIGURED") return "Crawly is not configured";
    if (err.code === "CRAWLY_RATE_LIMITED") return "Crawly daily limit reached";
    if (err.code === "CRAWLY_TIMEOUT") return "Crawly timed out";
    const where = err.endpoint ? `Crawly ${err.endpoint}` : "Crawly";
    return err.upstreamStatus ? `${where} returned HTTP ${err.upstreamStatus}` : `${where} failed (${err.code || "error"})`;
  }

  // Provider order. WEBSITE_AUTHORITY_PROVIDER = "auto" (default: Crawly,
  // then Open PageRank if Crawly fails), "crawly" or "openpagerank".
  async function runProviders(domain) {
    const mode = authorityProvider();
    let crawlyError = null;

    if (mode !== "openpagerank") {
      if (Date.now() < rateLimitedUntil) {
        crawlyError = httpError(429, "Crawly's daily request limit was reached. Please try again later — your saved data is unchanged.", "CRAWLY_RATE_LIMITED");
      } else {
        try {
          const result = await fetchCrawlyAuthority(domain);
          if (result.spamStatus === "error" && /rate limit/i.test(result.spamError || "")) {
            rateLimitedUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
          }
          return {
            data: crawlyRowData(result),
            warning: result.spamStatus === "error"
              ? "Authority metrics were updated, but Crawly's spam score request failed for this check."
              : null,
          };
        } catch (err) {
          if (err && err.code === "CRAWLY_RATE_LIMITED") rateLimitedUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
          crawlyError = err;
        }
      }
      if (mode === "crawly" || !getOpenPageRankKey()) throw crawlyError;
      console.warn("[seo-authority] Crawly failed, falling back to Open PageRank", JSON.stringify({
        domain, code: crawlyError?.code || null, reason: describeCrawlyFailure(crawlyError),
      }));
    }

    const reason = describeCrawlyFailure(crawlyError);
    let opr;
    try {
      opr = await fetchOpenPageRank(domain);
    } catch (oprErr) {
      if (!crawlyError) throw oprErr;
      // Both providers failed — say exactly what each one answered.
      const err = httpError(
        oprErr.status === 429 && crawlyError.status === 429 ? 429 : 502,
        `Website authority is unavailable right now. ${reason}; Open PageRank: ${oprErr.message} Previously saved data is unchanged.`,
        "AUTHORITY_PROVIDERS_FAILED"
      );
      err.endpoint = crawlyError.endpoint;
      err.upstreamStatus = crawlyError.upstreamStatus;
      err.trace = crawlyError.trace;
      throw err;
    }

    const notes = [];
    if (crawlyError) notes.push(`Crawly is unavailable right now (${reason}), so this check used Open PageRank.`);
    if (!opr.found) {
      notes.push(`${domain} is not in Open PageRank's index yet${opr.dataAsOf ? ` (data as of ${opr.dataAsOf.toISOString().slice(0, 10)})` : ""}, so no authority score is available for it.`);
    } else {
      notes.push("Open PageRank does not provide Spam Score or total Backlinks.");
    }
    return { data: oprRowData(opr, crawlyError ? reason : null), warning: notes.join(" ") };
  }

  async function resolveProject(req, source) {
    const seoProjectId = toInt(source.seoProjectId);
    if (!seoProjectId) throw httpError(400, "seoProjectId required", "PROJECT_REQUIRED");
    const hasClient = source.clientId !== undefined && source.clientId !== "" && source.clientId !== null;
    if (!hasClient) throw httpError(400, "clientId required", "CLIENT_REQUIRED");
    const clientId = toInt(source.clientId);
    if (clientId === null) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    const project = await getSeoScopedProject(req.user, seoProjectId, clientId);
    if (!project) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    return project;
  }

  function websiteInfo(project) {
    const raw = (project.websiteUrl || "").trim();
    if (!raw) return { websiteStatus: "missing", domain: null };
    const domain = authorityDomainFromWebsiteUrl(raw);
    if (!domain) return { websiteStatus: "invalid", domain: null };
    return { websiteStatus: "ok", domain };
  }

  // Everything the page needs, read from THIS project's rows only, and only
  // for the project's CURRENT domain — if the website URL was changed, the
  // old domain's numbers are never shown as the current site's authority.
  async function buildState(project) {
    const { websiteStatus, domain } = websiteInfo(project);
    let history = [];
    let previousDomainChecks = 0;
    if (domain) {
      [history, previousDomainChecks] = await Promise.all([
        prisma.seoWebsiteAuthorityCheck.findMany({
          where: { seoProjectId: project.id, domain },
          orderBy: [{ checkedAt: "desc" }, { id: "desc" }],
          take: HISTORY_LIMIT,
        }),
        prisma.seoWebsiteAuthorityCheck.count({
          where: { seoProjectId: project.id, NOT: { domain } },
        }),
      ]);
    } else {
      previousDomainChecks = await prisma.seoWebsiteAuthorityCheck.count({ where: { seoProjectId: project.id } });
    }

    // Defence in depth: never hand back a row that isn't this project's.
    history = history.filter((r) => r.seoProjectId === project.id && r.domain === domain);
    const latest = history[0] || null;

    const minutes = cooldownMinutes();
    const nextCheckAvailableAt = latest && minutes > 0
      ? new Date(new Date(latest.checkedAt).getTime() + minutes * 60 * 1000)
      : null;

    return {
      project: {
        id: project.id,
        clientId: project.clientId,
        name: project.name,
        websiteUrl: project.websiteUrl || "",
      },
      websiteStatus,
      domain,
      latest: latest ? mapCheck(latest) : null,
      history: history.map(mapCheck),
      previousDomainChecks,
      cooldown: {
        minutes,
        nextCheckAvailableAt: nextCheckAvailableAt && nextCheckAvailableAt > new Date() ? nextCheckAvailableAt : null,
      },
      checkInProgress: inFlightByProject.has(project.id),
    };
  }

  // Stored data only — never calls Crawly. Used on page load and "Refresh".
  router.get("/website-authority/latest", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      res.json(await buildState(project));
    } catch (err) {
      sendError(res, err, "latest failed");
    }
  });

  router.post("/website-authority/check", async (req, res) => {
    let project;
    try {
      project = await resolveProject(req, req.body || {});
    } catch (err) {
      return sendError(res, err, "check failed");
    }

    const { websiteStatus, domain } = websiteInfo(project);
    if (websiteStatus === "missing") {
      return res.status(400).json({
        error: "This project has no website URL set. Add one to the project first.",
        code: "MISSING_WEBSITE_URL",
      });
    }
    if (websiteStatus === "invalid") {
      return res.status(400).json({
        error: "This project's website URL is not a valid public domain. Update the project's website URL first.",
        code: "INVALID_WEBSITE_URL",
      });
    }

    if (inFlightByProject.has(project.id)) {
      return res.status(409).json({
        error: "An authority check is already running for this project. Please wait for it to finish.",
        code: "CHECK_IN_PROGRESS",
      });
    }

    // Claim the slot synchronously (before any await) so two requests that
    // arrive together can't both pass the check above.
    const releaseToken = Symbol("check");
    inFlightByProject.set(project.id, releaseToken);

    try {
      // Reuse a recent successful check for this SAME project + domain.
      const minutes = cooldownMinutes();
      if (minutes > 0) {
        const recent = await prisma.seoWebsiteAuthorityCheck.findFirst({
          where: {
            seoProjectId: project.id,
            domain,
            checkedAt: { gte: new Date(Date.now() - minutes * 60 * 1000) },
          },
          orderBy: [{ checkedAt: "desc" }, { id: "desc" }],
        });
        if (recent) {
          console.log("[seo-authority] reused recent check", JSON.stringify({
            seoProjectId: project.id, clientId: project.clientId, domain, checkId: recent.id,
          }));
          inFlightByProject.delete(project.id);
          const state = await buildState(project);
          return res.json({
            ...state,
            result: "recent",
            message: `This website was checked less than ${minutes} minutes ago, so the saved result is shown instead of using another Crawly request.`,
            warning: null,
          });
        }
      }

      console.log("[seo-authority] check", JSON.stringify({
        seoProjectId: project.id, clientId: project.clientId, websiteUrl: project.websiteUrl, domain,
        provider: authorityProvider(),
      }));

      const { data, warning } = await runProviders(domain);

      // Saved against the verified project.id, with the exact domain and
      // website URL that were sent to the provider.
      const created = await prisma.seoWebsiteAuthorityCheck.create({
        data: {
          seoProjectId: project.id,
          domain,
          websiteUrl: project.websiteUrl,
          ...data,
          createdById: req.user?.id ?? null,
        },
      });

      inFlightByProject.delete(project.id);
      const state = await buildState(project);
      if (!state.latest || state.latest.id !== created.id) {
        // Should never happen: the row just written must be this project's newest.
        console.error("[seo-authority] saved check is not the latest for its project", JSON.stringify({
          seoProjectId: project.id, checkId: created.id,
        }));
      }
      return res.status(201).json({
        ...state,
        result: "checked",
        message: null,
        warning,
      });
    } catch (err) {
      console.warn("[seo-authority] check failed", JSON.stringify({
        seoProjectId: project.id,
        clientId: project.clientId,
        websiteUrl: project.websiteUrl,
        domain,
        code: err?.code || null,
        endpoint: err?.endpoint || null,
        crawlyStatus: err?.upstreamStatus ?? null,
        trace: err?.trace || null,
      }));
      return sendError(res, err, "check failed");
    } finally {
      if (inFlightByProject.get(project.id) === releaseToken) inFlightByProject.delete(project.id);
    }
  });
};
