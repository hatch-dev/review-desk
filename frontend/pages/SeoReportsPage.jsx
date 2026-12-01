// SEO → Reports. Restored from the live build (Oct 27): one card per
// client-ready Word report (keywords, backlinks), built in the browser with
// the existing report generators.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa6";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import SeoProjectSectionNav from "../components/seo/SeoProjectSectionNav";
import { seoClientsAPI } from "../api/seoClientsApi";
import { seoKeywordsAPI } from "../api/seoKeywordsApi";
import { seoBacklinksAPI } from "../api/seoBacklinksApi";
import { idFromParam, slugify } from "../utils/helpers";
import { buildSeoKeywordReportBlob } from "../utils/seoReport";
import { buildSeoBacklinkReportBlob } from "../utils/seoBacklinkReport";
import "../styles/seoReports.css";

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function SeoReportsPage() {
  const { clientId: clientParam, projectId: projectParam } = useParams();
  const clientId = idFromParam(clientParam);
  const projectId = idFromParam(projectParam);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [keywords, setKeywords] = useState(null); // null = loading
  const [backlinkReport, setBacklinkReport] = useState(undefined); // undefined = loading, null = none
  const [preparing, setPreparing] = useState(""); // key of the report being built
  const [message, setMessage] = useState(null);
  const pageKeyRef = useRef("");
  pageKeyRef.current = `${clientId}:${projectId}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setClient(null);
    setProject(null);
    setKeywords(null);
    setBacklinkReport(undefined);
    setMessage(null);
    setPreparing("");

    Promise.all([seoClientsAPI.getOne(clientId), getSeoProjectForClient(clientId, projectId)])
      .then(([loadedClient, loadedProject]) => {
        if (!cancelled) { setClient(loadedClient); setProject(loadedProject); }
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });

    seoKeywordsAPI.list(projectId)
      .then((list) => { if (!cancelled) setKeywords((list || []).filter((k) => k.seoProjectId === projectId)); })
      .catch(() => { if (!cancelled) setKeywords([]); });

    seoBacklinksAPI.report(projectId, clientId)
      .then((report) => { if (!cancelled) setBacklinkReport(report && report.project?.id === projectId ? report : null); })
      .catch(() => { if (!cancelled) setBacklinkReport(null); });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, projectId]);

  useDocumentHead(
    project ? `${project.name} — Reports` : "Reports",
    project && client ? `SEO reports for ${project.name} (${client.name}).` : undefined
  );

  const basePath = `/seo/clients/${clientId}/projects/${projectId}`;

  const runDownload = async (key, build) => {
    if (preparing) return;
    const pageKey = pageKeyRef.current;
    setPreparing(key);
    setMessage(null);
    try {
      await build();
      if (pageKeyRef.current === pageKey) setMessage({ type: "success", text: "Report downloaded." });
    } catch (err) {
      if (pageKeyRef.current === pageKey) setMessage({ type: "error", text: err.message || "Could not create the report." });
    } finally {
      if (pageKeyRef.current === pageKey) setPreparing("");
    }
  };

  const downloadKeywordReport = () => runDownload("keywords", async () => {
    const records = [...keywords].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const blob = await buildSeoKeywordReportBlob(client, project, records);
    downloadBlob(blob, `${slugify(project.name)}-seo-keyword-report.docx`);
  });

  const downloadBacklinkReport = () => runDownload("backlinks", async () => {
    // Re-fetch so the report always reflects the latest saved snapshot.
    const report = await seoBacklinksAPI.report(projectId, clientId);
    if (!report || report.project?.id !== projectId) throw new Error("Report data does not match this project.");
    const blob = await buildSeoBacklinkReportBlob(report, client);
    downloadBlob(blob, `${slugify(project.name)}-seo-backlink-report.docx`);
  });

  if (loading) return <div className="empty">Loading project…</div>;
  if (loadError) return <div className="empty" style={{ color: "var(--danger)" }}>{loadError}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const keywordCount = keywords ? keywords.length : null;
  const hasBacklinks = !!backlinkReport?.latest;

  const reports = [
    {
      key: "keywords",
      title: "Keyword Report",
      icon: "target",
      status: keywordCount == null ? "Loading…" : keywordCount ? `${keywordCount} keywords tracked` : "No keywords yet",
      ready: !!keywordCount,
      onDownload: downloadKeywordReport,
      emptyAction: () => navigate(`${basePath}/keywords`),
      emptyLabel: "Add keywords",
    },
    {
      key: "backlinks",
      title: "Backlink Report",
      icon: "link",
      status:
        backlinkReport === undefined
          ? "Loading…"
          : hasBacklinks
            ? `${backlinkReport.latest.totalReferringDomains ?? backlinkReport.latest.backlinks?.length ?? 0} referring domains`
            : "No backlink data yet",
      ready: hasBacklinks,
      onDownload: downloadBacklinkReport,
      emptyAction: () => navigate(`${basePath}/backlinks`),
      emptyLabel: "Find backlinks",
    },
  ];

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

      <div className="rp-head">
        <h1>Reports</h1>
        <p className="muted">Download client-ready Word reports.</p>
      </div>

      {message && (
        <p className={`rp-message rp-${message.type}`} role={message.type === "error" ? "alert" : "status"}>
          {message.text}
        </p>
      )}

      <section className="rp-grid">
        {reports.map((report) => (
          <article key={report.key} className="panel rp-card">
            <div className="rp-icon" aria-hidden="true"><Icon name={report.icon} /></div>
            <h3>{report.title}</h3>
            <p className="muted">{report.status}</p>
            {report.ready ? (
              <button type="button" className="btn" onClick={report.onDownload} disabled={!!preparing}>
                <Icon name="download" /> {preparing === report.key ? "Preparing…" : "Download"}
              </button>
            ) : (
              <button type="button" className="btn secondary" onClick={report.emptyAction}>
                {report.emptyLabel}
              </button>
            )}
          </article>
        ))}
      </section>
    </>
  );
}
