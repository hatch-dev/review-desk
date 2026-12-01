// SEO → Website Authority. Restored from the live build (Oct 27): same texts,
// metrics, cooldown handling, notices and check history.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaArrowLeft, FaArrowsRotate } from "react-icons/fa6";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import SeoProjectSectionNav from "../components/seo/SeoProjectSectionNav";
import { seoClientsAPI } from "../api/seoClientsApi";
import { seoWebsiteAuthorityAPI } from "../api/seoWebsiteAuthorityApi";
import { idFromParam } from "../utils/helpers";
import "../styles/seoWebsiteAuthority.css";

const NA = "N/A";

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const formatCount = (value) => (isNumber(value) ? Math.round(value).toLocaleString() : NA);
const formatScore = (value) =>
  isNumber(value)
    ? Number.isInteger(value) ? value.toLocaleString() : (Math.round(value * 100) / 100).toLocaleString()
    : NA;
const formatRank = (value) => (isNumber(value) ? `#${Math.round(value).toLocaleString()}` : NA);

function formatCheckedAt(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function timeAgo(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.floor((now - date.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// Metric cards for a Crawly result.
const CRAWLY_METRICS = [
  {
    key: "authorityScore",
    label: "Authority Score",
    icon: "globe",
    hint: "Crawly's authority score from its own link index. Not Moz Domain Authority and not a Google metric.",
    render: (r) => ({
      value: formatScore(r.authorityScore),
      sub: r.authorityScore != null && r.authorityScoreSource === "harmonic_score" ? "Crawly harmonic score" : null,
    }),
  },
  {
    key: "referringDomains",
    label: "Referring Domains",
    icon: "link",
    hint: "Unique domains linking to this website (Crawly index).",
    render: (r) => ({ value: formatCount(r.referringDomains) }),
  },
  {
    key: "totalBacklinks",
    label: "Backlinks",
    icon: "share",
    hint: "Total inbound links pointing to this website (Crawly index).",
    render: (r) => ({ value: formatCount(r.totalBacklinks) }),
  },
  {
    key: "spamScore",
    label: "Spam Score",
    icon: "alert",
    hint: "Crawly spam score (0–100) from link density, IP diversity and authority signals. Lower is better.",
    render: (r) =>
      r.spamStatus === "error"
        ? { value: "Unavailable", sub: "Spam score request failed on this check", muted: true }
        : { value: isNumber(r.spamScore) ? `${formatScore(r.spamScore)} / 100` : NA, sub: r.spamRisk ? `Risk: ${r.spamRisk}` : null },
  },
  {
    key: "harmonicRank",
    label: "Harmonic Rank",
    icon: "chart",
    hint: "Crawly harmonic centrality rank across its index. Lower rank = stronger.",
    render: (r) => ({ value: formatRank(r.harmonicRank) }),
  },
  {
    key: "pageRankRank",
    label: "PageRank Rank",
    icon: "activity",
    hint: "Crawly PageRank-based rank across its index. Lower rank = stronger. Not Google PageRank.",
    render: (r) => ({ value: formatRank(r.pageRankRank) }),
  },
];

const NOT_FROM_OPR = "Not provided by Open PageRank";

// Metric cards for an Open PageRank (fallback) result.
const OPR_METRICS = [
  {
    key: "openPageRank",
    label: "Open PageRank",
    icon: "globe",
    hint: "Open PageRank score (0–10, log scale) from the Common Crawl link graph. Not Moz Domain Authority and not a Google metric.",
    render: (r) =>
      r.oprFound === false
        ? { value: NA, sub: "Not in Open PageRank's index yet", muted: true }
        : { value: isNumber(r.openPageRank) ? `${formatScore(r.openPageRank)} / 10` : NA },
  },
  {
    key: "oprRank",
    label: "Domain Rank",
    icon: "chart",
    hint: "Position among all domains in Open PageRank. Lower rank = stronger.",
    render: (r) => ({ value: formatRank(r.oprRank) }),
  },
  {
    key: "referringDomains",
    label: "Referring Domains",
    icon: "link",
    hint: "Unique domains linking to this website (Open PageRank).",
    render: (r) => ({ value: formatCount(r.referringDomains) }),
  },
  {
    key: "totalBacklinks",
    label: "Backlinks",
    icon: "share",
    hint: "Total inbound links pointing to this website.",
    render: () => ({ value: NA, sub: NOT_FROM_OPR, muted: true }),
  },
  {
    key: "spamScore",
    label: "Spam Score",
    icon: "alert",
    hint: "Spam risk of the domain's link profile.",
    render: () => ({ value: NA, sub: NOT_FROM_OPR, muted: true }),
  },
];

const isOpenPageRank = (record) => record && record.source === "openpagerank";

function historyAuthority(record) {
  if (isOpenPageRank(record)) {
    if (record.oprFound === false) return "Not indexed";
    return isNumber(record.openPageRank) ? `${formatScore(record.openPageRank)} / 10` : NA;
  }
  return formatScore(record.authorityScore);
}

function historySpam(record) {
  if (isOpenPageRank(record) || record.spamStatus === "unsupported") return NA;
  if (record.spamStatus === "error") return "Unavailable";
  return isNumber(record.spamScore) ? `${formatScore(record.spamScore)} / 100` : NA;
}

export default function SeoWebsiteAuthorityPage() {
  const { clientId: clientParam, projectId: projectParam } = useParams();
  const clientId = idFromParam(clientParam);
  const projectId = idFromParam(projectParam);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [data, setData] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState(null);
  const [justCheckedId, setJustCheckedId] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // Guards against responses for a project the user has already navigated away from.
  const pageKey = `${clientId}:${projectId}`;
  const pageKeyRef = useRef(pageKey);
  const checkLockRef = useRef(false);
  pageKeyRef.current = pageKey;

  const applyResponse = useCallback((response, key) => {
    if (pageKeyRef.current !== key || !response || !response.project) return false;
    if (response.project.id !== projectId || response.project.clientId !== clientId) {
      console.error("[website-authority] ignored a response for another project", response.project);
      return false;
    }
    if ([response.latest, ...(response.history || [])].some((record) => record && record.seoProjectId !== projectId)) {
      console.error("[website-authority] ignored a response containing another project's records");
      return false;
    }
    setData(response);
    return true;
  }, [clientId, projectId]);

  useEffect(() => {
    let cancelled = false;
    const key = pageKey;
    setLoading(true);
    setLoadError("");
    setClient(null);
    setProject(null);
    setData(null);
    setDataLoading(true);
    setDataError("");
    setNotice(null);
    setJustCheckedId(null);
    setChecking(false);
    setRefreshing(false);
    checkLockRef.current = false;

    Promise.all([seoClientsAPI.getOne(clientId), getSeoProjectForClient(clientId, projectId)])
      .then(([loadedClient, loadedProject]) => {
        if (!cancelled) { setClient(loadedClient); setProject(loadedProject); }
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });

    seoWebsiteAuthorityAPI.latest(projectId, clientId)
      .then((response) => { if (!cancelled) applyResponse(response, key); })
      .catch((err) => { if (!cancelled) setDataError(err.message || "Could not load authority data."); })
      .finally(() => { if (!cancelled) setDataLoading(false); });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, projectId]);

  const nextCheckAt = data?.cooldown?.nextCheckAvailableAt ? new Date(data.cooldown.nextCheckAvailableAt).getTime() : null;

  // Keep "x min ago" and the cooldown fresh.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!nextCheckAt) return undefined;
    const wait = nextCheckAt - Date.now();
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), wait + 500);
    return () => clearTimeout(timer);
  }, [nextCheckAt]);

  useDocumentHead(
    project ? `${project.name} — Website Authority` : "Website Authority",
    project && client ? `Website authority overview for ${project.name} (${client.name}).` : undefined
  );

  const basePath = `/seo/clients/${clientId}/projects/${projectId}`;
  const latest = data?.latest || null;
  const history = data?.history || [];
  const websiteStatus = data?.websiteStatus || null;
  const inCooldown = !!(nextCheckAt && nextCheckAt > now);
  const checkInProgress = !!data?.checkInProgress;
  const canCheck = websiteStatus === "ok" && !checking && !inCooldown && !checkInProgress && !dataLoading;

  // Reload saved data only — never a new Crawly request.
  const handleRefresh = async () => {
    if (refreshing || checking) return;
    const key = pageKey;
    setRefreshing(true);
    setDataError("");
    try {
      const response = await seoWebsiteAuthorityAPI.latest(projectId, clientId);
      if (applyResponse(response, key)) {
        setJustCheckedId(null);
        setNotice({
          type: "info",
          text: response.latest
            ? `Reloaded saved data. Latest check: ${formatCheckedAt(response.latest.checkedAt)}. No new Crawly request was made.`
            : "Reloaded. There is no saved authority data for this project yet.",
        });
      }
    } catch (err) {
      if (pageKeyRef.current === key) setNotice({ type: "error", text: `Could not reload saved data: ${err.message}` });
    } finally {
      if (pageKeyRef.current === key) setRefreshing(false);
    }
  };

  const handleCheck = async () => {
    if (checkLockRef.current || !canCheck) return;
    checkLockRef.current = true;
    const key = pageKey;
    setChecking(true);
    setNotice(null);
    try {
      const response = await seoWebsiteAuthorityAPI.check({ seoProjectId: projectId, clientId });
      if (!applyResponse(response, key)) return;
      if (response.result === "checked") {
        setJustCheckedId(response.latest?.id ?? null);
        setNotice(
          response.warning
            ? { type: "warning", text: response.warning }
            : { type: "success", text: `Authority checked just now for ${response.domain} via ${isOpenPageRank(response.latest) ? "Open PageRank" : "Crawly"}.` }
        );
      } else {
        setJustCheckedId(null);
        setNotice({ type: "info", text: response.message || "Showing the saved result from a recent check." });
      }
    } catch (err) {
      if (pageKeyRef.current !== key) return;
      // The live client read the server's `code` as err.apiCode; the local http
      // client keeps only the message, so the in-progress case is also matched by text.
      const inProgress = err.apiCode === "CHECK_IN_PROGRESS" || /already running/i.test(err.message || "");
      let message = err.message || "Authority check failed.";
      if (inProgress) message = "A check for this project is already running. Please wait a moment, then press Refresh.";
      else if (/timed out/i.test(message)) message = "The authority check is taking longer than expected. Press Refresh in a moment to see if it finished.";
      setNotice({ type: "error", text: `${message}${latest ? " Your previously saved data is unchanged." : ""}` });
    } finally {
      if (pageKeyRef.current === key) {
        checkLockRef.current = false;
        setChecking(false);
      }
    }
  };

  if (loading) return <div className="empty">Loading project…</div>;
  if (loadError) return <div className="empty" style={{ color: "var(--danger)" }}>{loadError}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const showsJustChecked = latest && justCheckedId != null && latest.id === justCheckedId;

  let status = { cls: "unassigned", text: "No data yet", title: "No authority check has been saved for this website" };
  if (dataLoading) status = { cls: "unassigned", text: "Loading…", title: "Loading saved authority data" };
  else if (checking) status = { cls: "pending", text: "Checking…", title: "Crawly authority check in progress" };
  else if (showsJustChecked) status = { cls: "approved", text: "Checked just now", title: "Fetched from Crawly moments ago" };
  else if (latest) status = { cls: "published", text: "Saved result", title: `Last checked ${formatCheckedAt(latest.checkedAt)}` };

  const lastChecked = latest ? `${formatCheckedAt(latest.checkedAt)} (${timeAgo(latest.checkedAt, now)})` : "Never";

  let checkTitle = "Run a Crawly authority check for this project's website";
  if (websiteStatus === "missing") checkTitle = "Add a website URL to this project first";
  else if (websiteStatus === "invalid") checkTitle = "This project's website URL is invalid";
  else if (checkInProgress) checkTitle = "A check is already running for this project";
  else if (inCooldown) checkTitle = `Checked recently — available again at ${formatTime(nextCheckAt)} (protects the Crawly daily limit)`;

  const checkButton = (
    <button type="button" className="btn" onClick={handleCheck} disabled={!canCheck} title={checkTitle}>
      <Icon name="search" /> {checking ? "Checking…" : "Check Authority"}
    </button>
  );

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(basePath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to {project.name}
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>{" · "}Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <SeoProjectSectionNav basePath={basePath} />

      <div className="wa-head">
        <div>
          <h1>Website Authority</h1>
          <p className="muted">
            How strong this project's website looks in the link index — authority score, spam score and the link profile behind them (Crawly, with Open PageRank as a fallback).
          </p>
        </div>
        <div className="toolbar">
          <span className={`badge ${status.cls}`} title={status.title}>{status.text}</span>
          <button
            type="button"
            className="btn secondary"
            onClick={handleRefresh}
            disabled={refreshing || checking || dataLoading}
            title="Reload the latest saved data (does not run a new Crawly check)"
          >
            <FaArrowsRotate /> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <article className="panel wa-url-card">
        <div className="wa-url-label">
          <span>Project Website URL</span>
          <span className="muted wa-last-checked">Last checked: {lastChecked}</span>
        </div>
        <div className="wa-url-row">
          <div className="readonly-box">
            {project.websiteUrl || "No website URL set for this project."}
            {data?.domain && (
              <span className="muted wa-domain-note">
                {" · Checked domain: "}<strong>{data.domain}</strong>
              </span>
            )}
          </div>
          {checkButton}
        </div>
        {websiteStatus === "invalid" && (
          <p className="wa-inline-msg wa-msg-error" role="alert">
            Invalid website URL — this project's URL isn't a valid public domain. Update it in the project settings.
          </p>
        )}
        {websiteStatus === "missing" && (
          <p className="wa-inline-msg wa-msg-error" role="alert">
            This project has no website URL. Add one in the project settings to check authority.
          </p>
        )}
        {inCooldown && websiteStatus === "ok" && !checking && (
          <p className="wa-inline-msg muted">
            Checked recently. A new check is available at {formatTime(nextCheckAt)} — this protects the Crawly daily request limit.
          </p>
        )}
      </article>

      {notice && (
        <div className={`wa-notice wa-notice-${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <button type="button" className="wa-notice-close" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      {dataLoading ? (
        <article className="panel wa-empty-state">
          <h3>Loading authority data…</h3>
        </article>
      ) : dataError && !data ? (
        <article className="panel wa-empty-state">
          <div className="wa-empty-icon"><Icon name="alert" /></div>
          <h3>Couldn't load authority data</h3>
          <p className="muted">{dataError}</p>
          <button type="button" className="btn secondary" onClick={handleRefresh} disabled={refreshing}>
            <FaArrowsRotate /> Try again
          </button>
        </article>
      ) : (
        <>
          {latest && (
            <>
              <section className={`wa-metrics-grid${checking ? " wa-is-checking" : ""}`} aria-label="Website authority metrics">
                {(isOpenPageRank(latest) ? OPR_METRICS : CRAWLY_METRICS).map((metric) => {
                  const shown = metric.render(latest);
                  const empty = shown.muted || shown.value === NA;
                  return (
                    <div key={metric.key} className="stat-card wa-metric-card">
                      <div className="wa-metric-top">
                        <span className="wa-metric-label">{metric.label}</span>
                        <span className="wa-metric-icon" aria-hidden="true"><Icon name={metric.icon} /></span>
                      </div>
                      <strong className={`wa-metric-value${empty ? " wa-metric-empty" : ""}`}>{shown.value}</strong>
                      {shown.sub && <span className="wa-metric-sub">{shown.sub}</span>}
                      <p className="muted wa-metric-hint">{metric.hint}</p>
                    </div>
                  );
                })}
              </section>
              {isOpenPageRank(latest) ? (
                <p className="muted wa-source-note">
                  Source: <strong>Open PageRank</strong> ({latest.domain})
                  {latest.dataAsOf ? ` · data as of ${new Date(latest.dataAsOf).toISOString().slice(0, 10)}` : ""}
                  {" · "}checked {formatCheckedAt(latest.checkedAt)}.
                  {latest.fallbackReason ? ` Used because ${latest.fallbackReason}.` : ""}
                  {" "}"N/A" means Open PageRank does not provide that metric.
                </p>
              ) : (
                <p className="muted wa-source-note">
                  Source: Crawly ({latest.domain}) · checked {formatCheckedAt(latest.checkedAt)}. "N/A" means Crawly did not return that metric.
                </p>
              )}
            </>
          )}

          {!latest && (
            <article className="panel wa-empty-state">
              <div className="wa-empty-icon"><Icon name={websiteStatus === "ok" ? "globe" : "alert"} /></div>
              {websiteStatus === "missing" ? (
                <>
                  <h3>No website URL set</h3>
                  <p className="muted">Add a website URL to <strong>{project.name}</strong> to check its authority.</p>
                </>
              ) : websiteStatus === "invalid" ? (
                <>
                  <h3>Invalid website URL</h3>
                  <p className="muted"><strong>{project.websiteUrl}</strong> isn't a valid public domain. Update the project's website URL first.</p>
                </>
              ) : (
                <>
                  <h3>{checking ? "Checking authority…" : "No authority data yet"}</h3>
                  <p className="muted">
                    Run an authority check to see Crawly's authority score, referring domains, backlinks and spam score for{" "}
                    <strong>{data?.domain || project.websiteUrl}</strong>.
                  </p>
                  {data?.previousDomainChecks > 0 && (
                    <p className="muted">
                      Earlier checks exist for this project's previous website URL. They aren't shown because the URL has changed.
                    </p>
                  )}
                  {checkButton}
                </>
              )}
            </article>
          )}

          {history.length > 1 && (
            <article className="panel data-table-wrap wa-history">
              <h3 className="wa-history-title">Check history — {data.domain}</h3>
              <div className="data-table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Checked</th>
                      <th>Source</th>
                      <th>Authority</th>
                      <th>Referring Domains</th>
                      <th>Backlinks</th>
                      <th>Spam Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((record) => (
                      <tr key={record.id}>
                        <td>{formatCheckedAt(record.checkedAt)}</td>
                        <td>{isOpenPageRank(record) ? "Open PageRank" : "Crawly"}</td>
                        <td>{historyAuthority(record)}</td>
                        <td>{formatCount(record.referringDomains)}</td>
                        <td>{isOpenPageRank(record) ? NA : formatCount(record.totalBacklinks)}</td>
                        <td>{historySpam(record)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          )}
        </>
      )}
    </>
  );
}
