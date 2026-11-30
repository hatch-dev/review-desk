import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp, seoProjectStatusConfig } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch } from "react-icons/io5";
import { FaArrowLeft } from "react-icons/fa6";
import { confirmDelete, successAlert } from "../utils/alerts";
import { imageUrl, seoClientsAPI } from "../services/api";
import { formatDate, idFromParam } from "../utils/helpers";

function ClientAvatar({ client, size = 56 }) {
  if (client.logo) {
    return (
      <img
        src={imageUrl(client.logo)}
        alt=""
        className="client-detail-avatar-img"
        style={{ width: size, height: size }}
      />
    );
  }
  const initials = (client.name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span className="avatar client-detail-avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials || "?"}
    </span>
  );
}

// SEO client page with strict project data isolation
export default function SeoClientProjectsPage() {
  const { clientId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const navigate = useNavigate();
  const { state, loadSeoProjectsForClient, deleteSeoProject } = useApp();

  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [modal, setModal] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setClient(null);
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      loadSeoProjectsForClient(parsedClientId),
    ])
      .then(([c]) => { if (!cancelled) setClient(c); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId]);

  useDocumentHead(
    client ? `${client.name} — SEO Projects` : "SEO Projects",
    client ? `SEO projects for ${client.name}.` : undefined
  );

 // Filter SEO projects strictly by client
  const projects = useMemo(
    () => (state.seoProjects || []).filter((p) => p.clientId === parsedClientId),
    [state.seoProjects, parsedClientId]
  );

  const visibleProjects = projects.filter((p) => {
    const value = debounced.toLowerCase().trim();
    if (!value) return true;
    return p.name?.toLowerCase().includes(value);
  });

  const openProject = (project) => navigate(`/seo/clients/${parsedClientId}/projects/${project.id}`);

  const handleDelete = async (project) => {
    if (!(await confirmDelete(`Delete SEO project "${project.name}"? This cannot be undone.`))) return;
    try {
      await deleteSeoProject(project.id);
      successAlert("SEO project deleted!", `"${project.name}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading client…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;

  return (
    <>
      <section className="page-head">
        <div>
          <button className="link-action" onClick={() => navigate("/seo/clients")} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to SEO Clients
          </button>
        </div>
      </section>

      {/* ── Client header / context ── */}
      <section className="panel seo-panel client-detail-header">
        <div className="client-detail-header-main">
          <ClientAvatar client={client} />
          <div className="client-detail-header-info">
            <div className="client-detail-header-title">
              <h1>{client.name}</h1>
            </div>
            <p className="muted">
              {client.company ? `${client.company} · ` : ""}{client.email}
            </p>
          </div>
        </div>
      </section>

      <section className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">SEO projects belonging to {client.name}.</p>
        </div>
        <button type="button" className="btn" onClick={() => setModal({ clientId: parsedClientId })}>
          <Icon name="plus" /> Add Project
        </button>
      </section>

      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search projects..."
          value={search}
          onInput={(e) => setSearch(e.target.value)}
        />
      </div>

      <DataTable
        onRowClick={openProject}
        columns={[
          {
            key: "name",
            header: "Project Name",
            render: (p) => (
              <button type="button" className="row-title-nav" onClick={() => openProject(p)}>
                {p.name}
              </button>
            ),
          },
          {
            key: "status",
            header: "Status",
            cardGroup: "top",
            render: (p) => {
              const info = seoProjectStatusConfig[p.status] || { className: "", label: p.status || "—" };
              return <span className={`badge ${info.className}`}>{info.label}</span>;
            },
          },
          {
            key: "progress",
            header: "Progress",
            cardGroup: "top",
            render: (p) => (
              p.progress != null ? (
                <div className="seo-progress-row seo-table-progress">
                  <div className="seo-progress-track">
                    <div className="seo-progress-fill" style={{ width: `${p.progress}%` }} />
                  </div>
                  <span className="seo-progress-value">{p.progress}%</span>
                </div>
              ) : <span className="muted">—</span>
            ),
          },
          { key: "createdAt", header: "Created Date", render: (p) => formatDate(p.createdAt) },
          {
            key: "options",
            header: "Action",
            render: (p) => (
              <RowActionsMenu
                previewLabel="View"
                onPreview={() => openProject(p)}
                onEdit={() => setModal({ id: p.id, clientId: parsedClientId })}
                onDelete={() => handleDelete(p)}
              />
            ),
          },
        ]}
        data={visibleProjects}
        itemLabel="projects"
        pageSize={10}
        hideViewToggle
        emptyMessage={search ? "No matching projects found." : `No SEO projects yet for ${client.name}.`}
      />

      {modal && (
        <Modal
          type="seoProject"
          context={modal}
          onClose={() => { setModal(null); loadSeoProjectsForClient(parsedClientId); }}
        />
      )}
    </>
  );
}