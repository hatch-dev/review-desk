// SEO project → Search Console — restored from the live build (Oct 27).
// Search performance straight from Google Search Console: property picker,
// "Add website" (TXT-record DNS verification), filters and results table.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa6";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable from "../components/DataTable";
import { seoClientsAPI } from "../services/api";
import { seoSearchConsoleAPI } from "../api/seoSearchConsoleApi";
import { formatDateTime, idFromParam } from "../utils/helpers";
import "../styles/seoContent.css";
import "../styles/seoSearchConsole.css";

const DIMENSIONS = [
  { value: "query", label: "Queries", header: "Query" },
  { value: "page", label: "Pages", header: "Page" },
  { value: "country", label: "Countries", header: "Country" },
  { value: "device", label: "Devices", header: "Device" },
  { value: "date", label: "Dates", header: "Date" },
];

const DEVICES = [
  { value: "", label: "All devices" },
  { value: "DESKTOP", label: "Desktop" },
  { value: "MOBILE", label: "Mobile" },
  { value: "TABLET", label: "Tablet" },
];

const AUTH_STATUS = {
  connected: { className: "approved", label: "Google connected" },
  needs_reconnect: { className: "pending", label: "Authorization expired" },
  insufficient_scope: { className: "pending", label: "Access not granted" },
};

const ROW_LIMIT = 250;

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

// Last 28 days ending 2 days ago (Search Console data lags ~2 days).
function defaultRange() {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 27);
  return { startDate: isoDate(start), endDate: isoDate(end) };
}

const formatCount = (v) => (v == null ? "—" : Number(v).toLocaleString());
const formatCtr = (v) => (v == null ? "—" : `${(v * 100).toFixed(2)}%`);
const formatPosition = (v) => (v == null ? "—" : Number(v).toFixed(1));

const errorCode = (err) => err.apiCode || err.code;

function setupErrorMessage(err) {
  const code = errorCode(err);
  if (code === "GSC_SETUP_SCOPE_MISSING") return "Setup pending: developer must reconnect Google once.";
  if (code === "GSC_API_DISABLED") return "Enable Site Verification API in Google Cloud.";
  if (code === "GSC_VERIFICATION_PENDING") return "Record not found yet. Try again later.";
  if (code === "GSC_RATE_LIMITED") return "Google is busy. Try again shortly.";
  return "Something went wrong. Please try again.";
}

const runParams = (f) => ({
  startDate: f.startDate,
  endDate: f.endDate,
  dimension: f.dimension,
  device: f.device,
  country: (f.country || "").trim().toLowerCase(),
  rowLimit: ROW_LIMIT,
});

export default function SeoSearchConsolePage() {
  const { clientId, projectId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState(null); // { type: "success" | "error", text }
  const [savingProperty, setSavingProperty] = useState(false);

  const [properties, setProperties] = useState(null);
  const [propertiesError, setPropertiesError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedSiteUrl, setPickedSiteUrl] = useState("");
  const [propertiesMeta, setPropertiesMeta] = useState(null);
  const [propertySearch, setPropertySearch] = useState("");

  const [filters, setFilters] = useState(() => ({ ...defaultRange(), dimension: "query", device: "", country: "" }));
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [performance, setPerformance] = useState(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [runErrorCode, setRunErrorCode] = useState("");
  const [hasRun, setHasRun] = useState(false);

  const [authorizeWebsite, setAuthorizeWebsite] = useState(null); // { message, website, code, autoSetup }
  const [setup, setSetup] = useState(null); // setup/start response with dns record
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState("");

  const statusRef = useRef(null);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Load client + project; reset all page state when either changes.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setClient(null);
    setProject(null);
    setPerformance(null);
    setRunError("");
    setRunErrorCode("");
    setHasRun(false);
    setProperties(null);
    setPickerOpen(false);
    setAuthorizeWebsite(null);
    setSetup(null);
    setSetupError("");
    setSetupBusy(false);
    Promise.all([seoClientsAPI.getOne(parsedClientId), getSeoProjectForClient(parsedClientId, parsedProjectId)])
      .then(([c, p]) => {
        if (!cancelled) {
          setClient(c);
          setProject(p);
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedClientId, parsedProjectId]);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await seoSearchConsoleAPI.status(parsedProjectId, parsedClientId));
    } catch (err) {
      setNotice({ type: "error", text: err.message });
    }
  }, [parsedProjectId, parsedClientId]);

  const runSearchConsole = useCallback(
    async (overrideFilters) => {
      const f = overrideFilters || appliedFilters;
      setRunning(true);
      setRunError("");
      setRunErrorCode("");
      setAuthorizeWebsite(null);
      try {
        const res = await seoSearchConsoleAPI.run(parsedProjectId, parsedClientId, runParams(f));
        if (res.status) setStatus(res.status);
        if (res.state === "select_property") {
          setPerformance(null);
          setProperties(res.properties);
          setPropertiesMeta({
            emptyReason: res.emptyReason,
            total: res.totalProperties,
            accessible: res.accessibleProperties,
            selectedPropertyAccessible: res.selectedPropertyAccessible,
          });
          setPropertySearch("");
          setPropertiesError("");
          setPickedSiteUrl(res.selectedSiteUrl || (res.suggestedSiteUrls?.length === 1 ? res.suggestedSiteUrls[0] : ""));
          setPickerOpen(true);
          setNotice({ type: "success", text: "Choose the Search Console property for this project. It is saved for this project only." });
          return;
        }
        setPerformance(res.performance);
        setHasRun(true);
        setPickerOpen(false);
        if (res.autoSelected) {
          setNotice({
            type: "success",
            text: `Search Console property for ${project?.websiteUrl || "this website"} found automatically: ${res.performance?.property?.siteUrl}`,
          });
        }
      } catch (err) {
        setPerformance(null);
        setHasRun(true);
        const code = errorCode(err);
        if (err.payload?.authorizeWebsite) {
          setAuthorizeWebsite({
            message: err.message,
            website: err.payload.website || "",
            code,
            autoSetup: !!err.payload.autoSetup,
          });
          setNotice(null);
          refreshStatus();
          return;
        }
        if (["GSC_NOT_CONNECTED", "GSC_RECONNECT_REQUIRED", "GSC_INSUFFICIENT_SCOPE"].includes(code)) {
          setNotice({ type: "error", text: err.message });
          refreshStatus();
          return;
        }
        setRunError(err.message);
        setRunErrorCode(code || "");
        if (!statusRef.current?.property) setNotice({ type: "error", text: err.message });
      } finally {
        setRunning(false);
      }
    },
    [appliedFilters, parsedProjectId, parsedClientId, refreshStatus, project]
  );

  // "Add website": registers the site and returns the DNS TXT record to add.
  const startSetup = async () => {
    if (setupBusy) return;
    setSetupBusy(true);
    setSetupError("");
    try {
      const res = await seoSearchConsoleAPI.setupStart(parsedProjectId, parsedClientId);
      if (res.state === "ready" || res.state === "verified") {
        setSetup(null);
        setNotice({ type: "success", text: "Website added. Loading data…" });
        await runSearchConsole();
        return;
      }
      setSetup(res);
    } catch (err) {
      setSetupError(setupErrorMessage(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const verifySetup = async () => {
    if (setupBusy) return;
    setSetupBusy(true);
    setSetupError("");
    try {
      const res = await seoSearchConsoleAPI.setupVerify(parsedProjectId, parsedClientId, runParams(appliedFilters));
      if (res.status) setStatus(res.status);
      setSetup(null);
      setAuthorizeWebsite(null);
      setHasRun(true);
      if (res.performance) setPerformance(res.performance);
      setNotice({ type: "success", text: "Verified! New sites show data in 2–3 days." });
      if (!res.performance) setRunError("No data yet. Check again in 2–3 days.");
    } catch (err) {
      setSetupError(setupErrorMessage(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ type: "success", text: `${label} copied.` });
    } catch {
      setNotice({ type: "error", text: "Could not copy — select the text and copy it manually." });
    }
  };

  useEffect(() => {
    setNotice(null);
    refreshStatus();
  }, [refreshStatus]);

  const connected = !!status?.connected || (status?.websiteAuthorizations || []).some((a) => a.status === "connected");
  const savedSiteUrl = status?.property?.siteUrl || "";

  // Opening the picker without a list (e.g. "Change property") loads the properties.
  useEffect(() => {
    if (!connected || !pickerOpen || properties) return undefined;
    let cancelled = false;
    setPropertiesMeta(null);
    setPropertySearch("");
    setPropertiesError("");
    seoSearchConsoleAPI
      .properties(parsedProjectId, parsedClientId)
      .then((res) => {
        if (cancelled) return;
        setProperties(res.properties);
        setPropertiesMeta({
          emptyReason: res.emptyReason,
          total: res.totalProperties,
          accessible: res.accessibleProperties,
          selectedPropertyAccessible: res.selectedPropertyAccessible,
        });
        setPickedSiteUrl(res.selectedSiteUrl || (res.suggestedSiteUrls?.length === 1 ? res.suggestedSiteUrls[0] : ""));
      })
      .catch((err) => {
        if (cancelled) return;
        setPropertiesError(err.message);
        const code = errorCode(err);
        if (code === "GSC_RECONNECT_REQUIRED" || code === "GSC_INSUFFICIENT_SCOPE") refreshStatus();
      });
    return () => {
      cancelled = true;
    };
  }, [connected, pickerOpen, properties, parsedProjectId, parsedClientId, refreshStatus]);

  const openPicker = () => {
    setProperties(null);
    setPickerOpen(true);
  };

  useDocumentHead(
    project ? `${project.name} — Search Console` : "Search Console",
    project && client ? `Google Search Console for ${project.name} (${client.name}).` : undefined
  );

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  const saveProperty = async () => {
    if (!pickedSiteUrl) return;
    setSavingProperty(true);
    setPropertiesError("");
    try {
      const res = await seoSearchConsoleAPI.selectProperty(parsedProjectId, parsedClientId, pickedSiteUrl);
      setStatus(res);
      setPickerOpen(false);
      setProperties(null);
      setNotice({ type: "success", text: `Property saved for this project: ${res.property?.siteUrl}` });
      runSearchConsole();
    } catch (err) {
      setPropertiesError(err.message);
    } finally {
      setSavingProperty(false);
    }
  };

  const applyFilters = (e) => {
    e?.preventDefault?.();
    const next = { ...filters };
    setAppliedFilters(next);
    runSearchConsole(next);
  };

  if (loading) return <div className="empty">Loading project…</div>;
  if (loadError) return <div className="empty" style={{ color: "var(--danger)" }}>{loadError}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const authBadge = (status?.account && AUTH_STATUS[status.status]) || null;
  const configured = status ? status.configured : true;
  const showPicker = connected && pickerOpen;
  const dimension = DIMENSIONS.find((d) => d.value === (performance?.dimension || appliedFilters.dimension)) || DIMENSIONS[0];
  const accountEmail = status?.account?.email;
  const searchTerm = propertySearch.trim().toLowerCase();

  const columns = [
    {
      key: "key",
      header: dimension.header,
      render: (row) =>
        dimension.value === "page" && row.key ? (
          <a href={row.key} target="_blank" rel="noopener noreferrer" className="gsc-key">{row.key}</a>
        ) : (
          <span className="gsc-key">{row.key ?? "—"}</span>
        ),
    },
    { key: "clicks", header: "Clicks", width: 100, render: (row) => formatCount(row.clicks) },
    { key: "impressions", header: "Impressions", width: 120, render: (row) => formatCount(row.impressions) },
    { key: "ctr", header: "CTR", width: 90, render: (row) => formatCtr(row.ctr) },
    { key: "position", header: "Avg. position", width: 120, render: (row) => formatPosition(row.position) },
  ];

  const totals = performance?.totals
    ? [
        { key: "clicks", label: "Total clicks", icon: "activity", value: formatCount(performance.totals.clicks) },
        { key: "impressions", label: "Total impressions", icon: "eye", value: formatCount(performance.totals.impressions) },
        { key: "ctr", label: "Average CTR", icon: "target", value: formatCtr(performance.totals.ctr) },
        { key: "position", label: "Average position", icon: "chart", value: formatPosition(performance.totals.position) },
      ]
    : [];

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(basePath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to {project.name}
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <div className="gsc-head">
        <div>
          <h1>Search Console</h1>
          <p className="muted">
            Search performance for this project straight from Google Search Console — clicks, impressions, CTR and average position.
          </p>
        </div>
        {authBadge && (
          <div className="toolbar">
            <span className={`badge ${authBadge.className}`} title="Google Search Console authorization status">
              {authBadge.label}
            </span>
          </div>
        )}
      </div>

      {notice && (
        <p className={`gsc-notice ${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}

      <article className="panel gsc-url-card">
        <div className="gsc-url-label">
          <span>Website URL</span>
          {accountEmail && (
            <span className="muted gsc-account">
              Google account: <strong>{accountEmail}</strong>
            </span>
          )}
        </div>
        <div className="gsc-url-row">
          <div className="readonly-box">{project.websiteUrl || "No website URL set for this project."}</div>
          <button
            type="button"
            className="btn"
            onClick={() => runSearchConsole()}
            disabled={!status || !configured || savingProperty || running}
          >
            <Icon name="search" /> {running ? "Running…" : "Run Search Console"}
          </button>
        </div>
        {status?.property && !pickerOpen && (
          <div className="gsc-property-row">
            <span>
              Property: <strong>{status.property.siteUrl}</strong>{" "}
              <span className="badge type">{status.property.type === "DOMAIN" ? "Domain" : "URL prefix"}</span>
              {!status.property.matchesProject && <span className="gsc-warn"> Does not match this project's website URL.</span>}
              {status.property.viaWebsiteAuthorization && status.property.accountEmail && (
                <span className="muted gsc-saved-for">Access authorized by {status.property.accountEmail} (website owner)</span>
              )}
              <span className="muted gsc-saved-for">
                Saved for {client.name} / {project.name}
                {status.property.selectedAt && <> on {formatDateTime(status.property.selectedAt)}</>}
              </span>
            </span>
            {connected && (
              <button type="button" className="link-action" onClick={openPicker} disabled={savingProperty || running}>
                Change property
              </button>
            )}
          </div>
        )}
      </article>

      {authorizeWebsite && (
        <article className="panel gsc-empty-state gsc-setup">
          <div className="gsc-empty-icon"><Icon name="lock" /></div>
          {setup ? (
            <>
              <h3>Add this TXT record in domain DNS, then verify</h3>
              <div className="gsc-setup-row">
                <code className="gsc-setup-code">{setup.dns.value}</code>
                <button type="button" className="btn secondary small" onClick={() => copyText(setup.dns.value, "TXT record")}>
                  Copy
                </button>
              </div>
              <button type="button" className="btn" onClick={verifySetup} disabled={setupBusy}>
                <Icon name="check" /> {setupBusy ? "Verifying…" : "Verify now"}
              </button>
            </>
          ) : (
            <>
              <h3>{authorizeWebsite.website || "This website"} is not in Search Console yet</h3>
              <button type="button" className="btn" onClick={startSetup} disabled={setupBusy || savingProperty}>
                <Icon name="plus" /> {setupBusy ? "Adding…" : "Add website"}
              </button>
            </>
          )}
          {setupError && <p className="gsc-notice error" role="alert">{setupError}</p>}
        </article>
      )}

      {status && !configured && (
        <article className="panel gsc-empty-state">
          <div className="gsc-empty-icon"><Icon name="gear" /></div>
          <h3>Search Console isn't configured on the server</h3>
          <p className="muted">
            Missing server settings: <strong>{(status.missingConfig || []).join(", ")}</strong>. Add them to the API environment and restart it.
          </p>
        </article>
      )}

      {showPicker && (
        <article className="panel gsc-picker">
          <div className="gsc-section-head">
            <h3>Search Console properties for {project.websiteUrl}</h3>
            {pickerOpen && savedSiteUrl && (
              <button type="button" className="link-action" onClick={() => setPickerOpen(false)}>Cancel</button>
            )}
          </div>
          {propertiesError && <p className="gsc-notice error" role="alert">{propertiesError}</p>}
          {!properties && !propertiesError && <div className="empty">Loading properties from Google…</div>}
          {propertiesMeta?.selectedPropertyAccessible === false && (
            <p className="gsc-notice error" role="alert">
              The saved property <strong>{savedSiteUrl}</strong> is no longer accessible to {accountEmail || "the connected Google account"}.
              {" "}Choose another property, or ask the site owner to add this account in Search Console.
            </p>
          )}
          {properties && propertiesMeta?.emptyReason === "no_properties" && (
            <div className="gsc-empty-inline">
              <p><strong>{accountEmail || "The connected Google account"} has no Search Console property for this website.</strong></p>
              <p className="muted">
                Ask the website owner to add this account in Search Console → Settings → Users and permissions (Restricted is enough), or verify the website in Search Console with this account. Then click Run Search Console again.
              </p>
            </div>
          )}
          {properties && propertiesMeta?.emptyReason === "no_verified_properties" && (
            <div className="gsc-empty-inline">
              <p><strong>This website's property can't be used yet.</strong></p>
              <p className="muted">
                {accountEmail || "The connected Google account"} is listed on this website's property but is not a verified user, so Google returns no data. Ask the owner to add this account as a Full or Restricted user in Search Console.
              </p>
            </div>
          )}
          {properties && properties.length > 0 && (
            <>
              {properties.length > 6 && (
                <input
                  type="search"
                  className="select-inline gsc-property-search"
                  placeholder={`Search ${properties.length} properties…`}
                  value={propertySearch}
                  onChange={(e) => setPropertySearch(e.target.value)}
                  aria-label="Search properties"
                />
              )}
              <ul className="gsc-property-list">
                {properties
                  .filter((p) => !searchTerm || p.displayName.toLowerCase().includes(searchTerm))
                  .map((p) => (
                    <li key={p.siteUrl}>
                      <label className={`gsc-property${p.hasDataAccess ? "" : " disabled"}${pickedSiteUrl === p.siteUrl ? " picked" : ""}`}>
                        <input
                          type="radio"
                          name="gsc-property"
                          value={p.siteUrl}
                          checked={pickedSiteUrl === p.siteUrl}
                          disabled={!p.hasDataAccess}
                          onChange={() => setPickedSiteUrl(p.siteUrl)}
                        />
                        <span className="gsc-property-name">{p.displayName}</span>
                        <span className="badge type">{p.type === "DOMAIN" ? "Domain" : "URL prefix"}</span>
                        {p.selected && <span className="badge type">Current</span>}
                        {p.recommended && <span className="badge approved">Recommended</span>}
                        {p.scopedToWebsite && (
                          <span className="muted gsc-property-note">Covers more than this website — data is filtered to this website's pages</span>
                        )}
                        {!p.hasDataAccess && <span className="muted gsc-property-note">Unverified — no data access</span>}
                      </label>
                    </li>
                  ))}
              </ul>
              {searchTerm && !properties.some((p) => p.displayName.toLowerCase().includes(searchTerm)) && (
                <p className="muted">No properties match “{propertySearch.trim()}”.</p>
              )}
              <p className="muted gsc-footnote" style={{ marginTop: 0, marginBottom: 10 }}>
                Only properties of this project's website are listed. The choice is saved for <strong>{client.name}</strong> / <strong>{project.name}</strong> only.
              </p>
              <div className="gsc-picker-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={saveProperty}
                  disabled={savingProperty || !pickedSiteUrl || pickedSiteUrl === savedSiteUrl}
                >
                  <Icon name="check" /> Use this property
                </button>
              </div>
            </>
          )}
        </article>
      )}

      {savedSiteUrl && !pickerOpen && (
        <article className="panel gsc-performance">
          <div className="gsc-section-head">
            <h3>Search performance</h3>
            <span className="muted" style={{ fontSize: 12.5 }}>
              {running ? "Loading…" : performance ? `${performance.range.startDate} to ${performance.range.endDate}` : ""}
            </span>
          </div>

          <form className="gsc-filters" onSubmit={applyFilters}>
            <label>
              <span>From</span>
              <input
                type="date"
                className="select-inline"
                value={filters.startDate}
                max={filters.endDate}
                onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                className="select-inline"
                value={filters.endDate}
                min={filters.startDate}
                max={isoDate(new Date())}
                onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
              />
            </label>
            <label>
              <span>Group by</span>
              <select className="select-inline" value={filters.dimension} onChange={(e) => setFilters((f) => ({ ...f, dimension: e.target.value }))}>
                {DIMENSIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </label>
            <label>
              <span>Device</span>
              <select className="select-inline" value={filters.device} onChange={(e) => setFilters((f) => ({ ...f, device: e.target.value }))}>
                {DEVICES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </label>
            <label>
              <span>Country</span>
              <input
                type="text"
                className="select-inline gsc-country"
                value={filters.country}
                maxLength={3}
                placeholder="e.g. ind"
                onChange={(e) => setFilters((f) => ({ ...f, country: e.target.value }))}
              />
            </label>
            <button type="submit" className="btn secondary" disabled={running}>
              <Icon name="filter" /> Apply
            </button>
          </form>

          {!hasRun && !running && !runError && (
            <p className="muted">
              Click <strong>Run Search Console</strong> to load the latest data for <strong>{savedSiteUrl}</strong>.
            </p>
          )}

          {runError && (
            <p className="gsc-notice error" role="alert">
              {runError}
              {(runErrorCode === "GSC_PROPERTY_ACCESS_DENIED" || runErrorCode === "GSC_PROPERTY_NOT_FOUND") && (
                <>
                  {" "}
                  <button type="button" className="link-action" onClick={openPicker}>Choose another property</button>
                </>
              )}
            </p>
          )}

          {performance?.scope?.pageFilter && !runError && (
            <p className="muted gsc-footnote" style={{ marginTop: 0 }}>
              Property <strong>{performance.property.siteUrl}</strong> covers more than this website, so results are limited to pages of <strong>{performance.scope.website}</strong>.
            </p>
          )}

          {performance && !performance.hasData && !runError && (
            <p className="muted">
              Google Search Console has no data for this property with these filters and dates. New properties can take a few days to collect data.
            </p>
          )}

          {performance && performance.hasData && (
            <>
              <section className="dashboard-grid content-summary-grid">
                {totals.map((t) => (
                  <div key={t.key} className="stat-card">
                    <div className="stat-card-top">
                      <div className="icon-label">
                        <span className="stat-icon"><Icon name={t.icon} /></span>
                        <span className="stat-label">{t.label}</span>
                      </div>
                    </div>
                    <strong className="stat-value">{t.value}</strong>
                  </div>
                ))}
              </section>
              {performance.dimension !== "none" && (
                <DataTable
                  columns={columns}
                  data={performance.rows.map((row, i) => ({ ...row, _rowKey: `${row.key}-${i}` }))}
                  keyField="_rowKey"
                  pageSize={10}
                  hideViewToggle
                  view="list"
                  itemLabel={dimension.label.toLowerCase()}
                  emptyMessage="No rows for these filters."
                />
              )}
              <p className="muted gsc-footnote">
                {performance.metricNotes?.position} {performance.metricNotes?.dataDelay}
                {performance.hasMore && ` Showing the top ${ROW_LIMIT} rows.`}
                {performance.fetchedAt && <> Loaded {formatDateTime(performance.fetchedAt)}.</>}
              </p>
            </>
          )}
        </article>
      )}
    </>
  );
}
