import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useApp, seoProjectStatusConfig } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { seoClientsAPI } from "../services/api";
import { errorAlert, confirmDelete, successAlert } from "../utils/alerts";
import { formatDate, idFromParam, slugify } from "../utils/helpers";
import { buildSeoKeywordReportBlob } from "../utils/seoReport";

function sectionFromPath(pathname) {
  if (pathname.endsWith("/tasks")) return "tasks";
  if (pathname.endsWith("/todo")) return "todo";
  if (pathname.endsWith("/keywords")) return "keywords";
  return "overview";
}

// Enforce client-scoped SEO project access
export default function SeoProjectDashboardPage() {
  const { clientId, projectId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const navigate = useNavigate();
  const location = useLocation();
  const section = sectionFromPath(location.pathname);

  const { state, getSeoProjectForClient, loadSeoKeywords, loadSeoBacklinks, searchSeoKeyword, deleteSeoKeyword } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setClient(null);
    setProject(null);
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      getSeoProjectForClient(parsedClientId, parsedProjectId),
      loadSeoKeywords(parsedProjectId),
      loadSeoBacklinks(parsedProjectId),
    ])
      .then(([c, p]) => { if (!cancelled) { setClient(c); setProject(p); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId]);

  useDocumentHead(
    project ? project.name : "SEO Project",
    project && client ? `${project.name} — SEO project for ${client.name}.` : undefined
  );

  const keywords = useMemo(
    () => (state.seoKeywords || []).filter((k) => k.seoProjectId === parsedProjectId),
    [state.seoKeywords, parsedProjectId]
  );
  const backlinks = useMemo(
    () => (state.seoBacklinks || []).filter((b) => b.seoProjectId === parsedProjectId),
    [state.seoBacklinks, parsedProjectId]
  );

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  if (loading) return <div className="empty">Loading project…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const statusInfo = seoProjectStatusConfig[project.status] || { className: "", label: project.status || "—" };

  return (
    <>
      <section className="page-head">
        <div>
          <button
            type="button"
            className="link-action"
            onClick={() => navigate(`/seo/clients/${parsedClientId}`)}
            style={{ marginBottom: 8 }}
          >
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to {client.name}'s Projects
          </button>
          <h1>{project.name}</h1>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            <span className={`badge ${statusInfo.className}`}>{statusInfo.label}</span>
          </p>
        </div>
      </section>

      {/* ── SEO Project section nav ── */}
      <div className="tabs seo-project-section-nav">
        <button type="button" className={section === "overview" ? "active" : ""} onClick={() => navigate(basePath)}>
          Overview
        </button>
        <button type="button" className={section === "tasks" ? "active" : ""} onClick={() => navigate(`${basePath}/tasks`)}>
          <Icon name="file" /> Tasks
        </button>
        <button type="button" className={section === "todo" ? "active" : ""} onClick={() => navigate(`${basePath}/todo`)}>
          <Icon name="check" /> To-Do
        </button>
        <button type="button" className={section === "keywords" ? "active" : ""} onClick={() => navigate(`${basePath}/keywords`)}>
          <Icon name="target" /> Keywords
        </button>
        <button type="button" className={section === "backlinks" ? "active" : ""} onClick={() => navigate(`${basePath}/backlinks`)}>
          <Icon name="link" /> Backlinks
        </button>
        <button type="button" onClick={() => navigate(`${basePath}/content`)}>
          <Icon name="file" /> Content
        </button>
        <button type="button" onClick={() => navigate(`${basePath}/technical`)}>
          <Icon name="activity" /> Technical SEO
        </button>
      </div>

      {section === "overview" && (
        <OverviewSection project={project} keywords={keywords} backlinks={backlinks} navigate={navigate} basePath={basePath} />
      )}
      {section === "tasks" && <ComingSoonSection label="Tasks" />}
      {section === "todo" && <ComingSoonSection label="To-Do" />}
      {section === "keywords" && (
        <KeywordsSection
          client={client}
          project={project}
          keywords={keywords}
          onSearch={(keyword) => searchSeoKeyword(parsedProjectId, keyword)}
          onDelete={(id) => deleteSeoKeyword(id)}
        />
      )}
    </>
  );
}

// Sum links, not domain rows
function sumBacklinkLinks(rows) {
  let known = false;
  const total = rows.reduce((sum, r) => {
    if (r.linkCount == null) return sum;
    known = true;
    return sum + r.linkCount;
  }, 0);
  return known ? total : null;
}

function OverviewSection({ project, keywords, backlinks, navigate, basePath }) {
  const totalLinks = sumBacklinkLinks(backlinks);
  const stats = [
    { key: "progress", label: "Progress", value: project.progress != null ? `${project.progress}%` : "—" },
    { key: "keywords", label: "Keywords", value: keywords.length, onClick: () => navigate(`${basePath}/keywords`) },
    {
      key: "backlinks",
      label: "Backlinks",
      value: totalLinks != null ? totalLinks.toLocaleString() : backlinks.length ? "—" : 0,
      onClick: () => navigate(`${basePath}/backlinks`),
    },
    { key: "domains", label: "Referring Domains", value: backlinks.length, onClick: () => navigate(`${basePath}/backlinks`) },
  ];
  return (
    <section className="dashboard-grid client-detail-stats">
      {stats.map((s) => (
        <div
          className={`stat-card ${s.onClick ? "clickable" : ""}`}
          key={s.key}
          onClick={s.onClick}
          role={s.onClick ? "button" : undefined}
          tabIndex={s.onClick ? 0 : undefined}
        >
          <div className="stat-card-top">
            <span className="stat-label">{s.label}</span>
          </div>
          <strong className="stat-value">{s.value}</strong>
        </div>
      ))}
    </section>
  );
}

function ComingSoonSection({ label }) {
  return (
    <section className="panel seo-panel">
      <p className="muted">{label} for this project will show up here once it's wired up on the backend.</p>
    </section>
  );
}

// Build and download the client-ready SEO Keyword Performance Report (.docx)
async function downloadKeywordReport(client, project, records) {
  const blob = await buildSeoKeywordReportBlob(client, project, records);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${slugify(project.name)}-seo-keyword-report.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Run fresh location-scoped keyword ranking
function KeywordsSection({ client, project, keywords, onSearch, onDelete }) {
  const [input, setInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [generatingReport, setGeneratingReport] = useState(false);

  const records = useMemo(
    () => [...keywords].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [keywords]
  );

  const runSearch = async (keyword) => {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    setSearching(true);
    setError("");
    try {
      await onSearch(trimmed);
    } catch (e) {
      const message = e.message || "Ranking search failed.";
      setError(message);
      errorAlert("Ranking search failed", message);
    } finally {
      setSearching(false);
    }
  };

  const addKeyword = async () => {
    if (!input.trim()) return;
    await runSearch(input);
    setInput("");
  };

  const downloadReport = async () => {
    setGeneratingReport(true);
    try {
      await downloadKeywordReport(client, project, records);
    } catch (e) {
      errorAlert("Report generation failed", e.message || "Could not generate the report.");
    } finally {
      setGeneratingReport(false);
    }
  };

  const removeKeyword = async (row) => {
    if (!(await confirmDelete(`Delete "${row.keyword}"? This removes its ranking history too.`))) return;
    setDeletingId(row.id);
    try {
      await onDelete(row.id);
      successAlert("Keyword deleted!");
    } catch (e) {
      errorAlert("Delete failed", e.message || "Could not delete this keyword.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <p className="muted" style={{ marginBottom: 12 }}>
        Rankings are checked against <strong>{project.websiteUrl}</strong> in <strong>{project.location}</strong>.
      </p>

      <div className="search-box" style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: 560, flexWrap: "wrap" }}>
        {/* <i><IoSearch /></i> */}
        <input
          type="text"
          placeholder="Enter keyword..."
          value={input}
          onInput={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") addKeyword(); }}
          disabled={searching}
        />
        <button type="button" className="btn" onClick={addKeyword} disabled={searching || !input.trim()}>
          {searching ? "Searching…" : "Search"}
        </button>
        <button
          type="button"
          className="btn secondary"
          onClick={downloadReport}
          disabled={!records.length || generatingReport}
        >
          <Icon name="download" /> {generatingReport ? "Generating…" : "Report"}
        </button>
      </div>

      {error && <p style={{ color: "var(--danger)", fontSize: 14, marginTop: 8 }}>{error}</p>}

      <DataTable
        columns={[
          { key: "keyword", header: "Keyword", render: (r) => r.keyword },
          {
            key: "rank",
            header: "Rank",
            render: (r) => (r.rank != null ? r.rank : <span className="muted">N/L</span>),
          },
          { key: "date", header: "Date", render: (r) => formatDate(r.createdAt) },
          {
            key: "action",
            header: "Action",
            render: (r) => (
              <RowActionsMenu
                extraItems={[
                  { key: "search-again", label: "Search Again", icon: "search", onClick: () => runSearch(r.keyword) },
                ]}
                onDelete={deletingId === r.id ? undefined : () => removeKeyword(r)}
              />
            ),
          },
        ]}
        data={records}
        itemLabel="keywords"
        pageSize={10}
        hideViewToggle
        emptyMessage="No keywords tracked for this project yet."
      />
    </>
  );
}