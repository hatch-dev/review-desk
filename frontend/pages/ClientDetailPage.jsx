import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useApp, seoProjectStatusConfig } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActions, RowActionsMenu } from "../components/DataTable";
import SocialConnectionsPanel from "../components/SocialConnectionsPanel";
import { PrototypeStatusBadge, PrototypeTypeBadge, openPrototype } from "../components/prototype/PrototypeCard";
import { FaArrowLeft } from "react-icons/fa6";
import {
  FaFolderOpen, FaRegClone, FaChartLine, FaRegBell, FaRegClock,
  FaBullseye, FaLink, FaRegFileAlt,
} from "react-icons/fa";
import { imageUrl } from "../services/api";
import { formatDate, formatRelativeTime, idFromParam, notificationLabel, withSlug } from "../utils/helpers";

const ICON_SIZE = { width: 18, height: 18 };

// ──── Project doesn't have `status` or `deadline` 
const mockProjectStatusConfig = {
  Active: { className: "approved", label: "Active" },
  "In Review": { className: "pending", label: "In Review" },
  Completed: { className: "published", label: "Completed" },
};

function seededDays(id, min, max) {
  const seed = Number(id) || 1;
  const span = max - min;
  // Simple deterministic pseudo-random spread so the same project always
  // renders the same mock deadline instead of jumping around on re-render.
  return min + ((seed * 2654435761) % (span + 1) + span + 1) % (span + 1);
}

function mockProjectDeadline(project) {
  const base = project.createdAt ? new Date(project.createdAt) : new Date();
  const d = new Date(base);
  d.setDate(d.getDate() + seededDays(project.id, 4, 45));
  return d;
}

function mockProjectStatus(project, promotions) {
  const projectPromos = promotions.filter((p) => p.projectId === project.id);
  if (!projectPromos.length) return "Active";
  if (projectPromos.every((p) => p.status === "Published")) return "Completed";
  if (projectPromos.some((p) => p.status === "Pending Approval" || p.status === "Revision Required")) return "In Review";
  return "Active";
}

function daysUntil(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function DeadlineCell({ date }) {
  const diff = daysUntil(date);
  const isSoon = diff <= 7;
  return (
    <span className={`deadline-cell${isSoon ? " deadline-soon" : ""}`}>
      {formatDate(date)}
      {isSoon && (
        <span className="deadline-warning" title={diff < 0 ? "Overdue" : "Deadline approaching"}>
          <FaRegClock size={11} />
          {diff < 0 ? "Overdue" : diff === 0 ? "Due today" : `${diff}d left`}
        </span>
      )}
    </span>
  );
}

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

export default function ClientDetailPage() {
  const { clientId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    state, loadClients, loadProjects, loadPromotions, loadPrototypes,
    loadSeoProjects, loadSeoKeywords, loadSeoBacklinks, loadNotifications,
  } = useApp();
  const { getClient, getClientPrototypes } = useSelectors();

  // Deep-links here can open directly on a tab, e.g. `?tab=seo` — used by
  // the SEO Dashboard's Clients list so a row click lands on this client's
  // SEO projects instead of the default Overview tab.
  const validTabs = ["overview", "projects", "prototypes", "seo", "social"];
  const initialTab = validTabs.includes(searchParams.get("tab")) ? searchParams.get("tab") : "overview";
  const [tab, setTab] = useState(initialTab); // overview | projects | prototypes | seo | social
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editModal, setEditModal] = useState(false);

  useEffect(() => {
    Promise.all([
      loadClients(),
      loadProjects(),
      loadPromotions(),
      loadPrototypes({ clientId: parsedClientId }),
      loadSeoProjects(),
      loadSeoKeywords(),
      loadSeoBacklinks(),
      loadNotifications(),
    ])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [clientId]);

  const client = getClient(parsedClientId);

  useDocumentHead(
    client ? client.name : "Client",
    client ? `${client.name} — client overview, projects, prototypes and SEO on Review Desk.` : undefined
  );

  const projects = useMemo(
    () => (state.projects || []).filter(
      (p) => p.clientIds?.includes(parsedClientId) || p.clientId === parsedClientId
    ),
    [state.projects, parsedClientId]
  );
  const projectIds = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);

  const prototypes = getClientPrototypes(parsedClientId);

  const seoProjects = useMemo(
    () => (state.seoProjects || []).filter((p) => p.clientId === parsedClientId),
    [state.seoProjects, parsedClientId]
  );
  const runningSeoProjects = seoProjects.filter((p) => p.status === "Active");

  // Real, unread notifications tied to this client's projects — same signal
  // PromotionCard.jsx already uses for its "new update" badge.
  const clientNotifications = useMemo(
    () => (state.notifications || []).filter((n) => n.projectId && projectIds.has(n.projectId)),
    [state.notifications, projectIds]
  );
  const unreadNotifications = clientNotifications.filter((n) => !n.isRead);

  const projectsEndingSoon = projects.filter((p) => daysUntil(mockProjectDeadline(p)) <= 7).length;

  // No explicit "active/inactive" field exists on Client — derive a
  // meaningful status from whether this client currently has any live work.
  const hasActiveWork = projects.length > 0 || prototypes.length > 0 || runningSeoProjects.length > 0;

  const overviewStats = [
    {
      key: "projects", label: "Total Projects", value: projects.length,
      icon: <FaFolderOpen style={ICON_SIZE} />, background: "#12a5c3",
      onClick: () => setTab("projects"),
    },
    {
      key: "prototypes", label: "Total Prototypes", value: prototypes.length,
      icon: <FaRegClone style={ICON_SIZE} />, background: "#7c6cf0",
      onClick: () => setTab("prototypes"),
    },
    {
      key: "seo", label: "Running SEO", value: runningSeoProjects.length,
      icon: <FaChartLine style={ICON_SIZE} />, background: "#2fae6b",
      onClick: () => setTab("seo"),
    },
    {
      key: "updates", label: "New Updates", value: unreadNotifications.length,
      icon: <FaRegBell style={ICON_SIZE} />, background: "#dc9a1f",
      onClick: () => setTab("projects"),
    },
    {
      key: "ending", label: "Ending Soon", value: projectsEndingSoon,
      icon: <FaRegClock style={ICON_SIZE} />, background: "#c94c4c",
      onClick: () => setTab("projects"),
    },
  ];

  if (loading) return <div className="empty">Loading client…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;

  const adminNames = client.adminNames?.length ? client.adminNames : (client.adminName ? [client.adminName] : []);

  return (
    <>
      <section className="page-head">
        <div>
          <button className="link-action" onClick={() => navigate("/clients")} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to Clients
          </button>
        </div>
        <div className="toolbar">
          <button className="btn secondary" onClick={() => setEditModal(true)}>
            <Icon name="edit" /> Edit
          </button>
        </div>
      </section>

      {/* ── Client Header ── */}
      <section className="panel seo-panel client-detail-header">
        <div className="client-detail-header-main">
          <ClientAvatar client={client} />
          <div className="client-detail-header-info">
            <div className="client-detail-header-title">
              <h1>{client.name}</h1>
              <span className={`badge ${hasActiveWork ? "approved" : "draft"}`}>
                {hasActiveWork ? "Active" : "Inactive"}
              </span>
            </div>
            <p className="muted">
              {client.company ? `${client.company} · ` : ""}{client.email}
            </p>
            <div className="client-detail-header-meta">
              <span className="muted">
                Client Admin{adminNames.length > 1 ? "s" : ""}:{" "}
                {adminNames.length ? (
                  <span className="client-detail-admin-names">
                    {adminNames.map((n) => (
                      <span key={n} className="badge admin">{n}</span>
                    ))}
                  </span>
                ) : (
                  <span className="badge unassigned">Unassigned</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── Overview: small summary cards ── */}
      <section className="dashboard-grid client-detail-stats">
        {overviewStats.map((s) => (
          <div
            className="stat-card clickable"
            key={s.key}
            onClick={s.onClick}
            role="button"
            tabIndex={0}
          >
            <div className="stat-card-top">
              <div className="icon-label">
                <span className="stat-icon" style={{ background: s.background, color: "#fff" }}>
                  {s.icon}
                </span>
                <span className="stat-label">{s.label}</span>
              </div>
            </div>
            <strong className="stat-value">{s.value}</strong>
          </div>
        ))}
      </section>

      {/* ── Tabs ── */}
      <div className="tabs">
        <button type="button" className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
          Overview
        </button>
        <button type="button" className={tab === "projects" ? "active" : ""} onClick={() => setTab("projects")}>
          Projects
        </button>
        <button type="button" className={tab === "prototypes" ? "active" : ""} onClick={() => setTab("prototypes")}>
          Prototypes
        </button>
        <button type="button" className={tab === "seo" ? "active" : ""} onClick={() => setTab("seo")}>
          SEO
        </button>
        <button type="button" className={tab === "social" ? "active" : ""} onClick={() => setTab("social")}>
          Social Media
        </button>
      </div>

      {tab === "overview" && (
        <OverviewTab
          client={client}
          projects={projects}
          prototypes={prototypes}
          seoProjects={seoProjects}
          notifications={clientNotifications}
          onViewProjects={() => setTab("projects")}
          onViewPrototypes={() => setTab("prototypes")}
          onViewSeo={() => setTab("seo")}
        />
      )}

      {tab === "projects" && (
        <ProjectsTab projects={projects} notifications={clientNotifications} adminNames={adminNames} navigate={navigate} />
      )}

      {tab === "prototypes" && (
        <PrototypesTab prototypes={prototypes} navigate={navigate} />
      )}

      {tab === "seo" && (
        <SeoTab seoProjects={seoProjects} navigate={navigate} />
      )}

      {tab === "social" && (
        <SocialConnectionsPanel clientId={client.id} />
      )}

      {editModal && (
        <Modal type="client" context={{ id: client.id }} onClose={() => { setEditModal(false); loadClients(); }} />
      )}
    </>
  );
}

// ── Overview tab: light-touch snapshot, no duplicated stat cards ──
function OverviewTab({ client, projects, prototypes, seoProjects, notifications, onViewProjects, onViewPrototypes, onViewSeo }) {
  const recentProjects = [...projects]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 3);
  const recentPrototypes = prototypes.slice(0, 3);
  const recentNotifications = [...notifications]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 4);

  return (
    <div className="client-detail-overview-grid">
      <section className="panel seo-panel">
        <div className="section-title with-action">
          <div>
            <h2>Recent Projects</h2>
            <p className="muted">Latest project activity for {client.name}.</p>
          </div>
          <button className="btn secondary small" onClick={onViewProjects}>View All</button>
        </div>
        {recentProjects.length ? (
          <ul className="client-detail-mini-list">
            {recentProjects.map((p) => (
              <li key={p.id}>
                <span className="row-title">{p.name}</span>
                <span className="muted">{formatDate(p.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No projects yet for this client.</p>
        )}
      </section>

      <section className="panel seo-panel">
        <div className="section-title with-action">
          <div>
            <h2>Recent Prototypes</h2>
            <p className="muted">Latest prototype activity for {client.name}.</p>
          </div>
          <button className="btn secondary small" onClick={onViewPrototypes}>View All</button>
        </div>
        {recentPrototypes.length ? (
          <ul className="client-detail-mini-list">
            {recentPrototypes.map((p) => (
              <li key={p.id}>
                <span className="row-title">{p.name}</span>
                <PrototypeStatusBadge status={p.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No prototypes yet for this client.</p>
        )}
      </section>

      <section className="panel seo-panel">
        <div className="section-title with-action">
          <div>
            <h2>SEO Snapshot</h2>
            <p className="muted">Running SEO work for {client.name}.</p>
          </div>
          <button className="btn secondary small" onClick={onViewSeo}>View All</button>
        </div>
        {seoProjects.length ? (
          <ul className="client-detail-mini-list">
            {seoProjects.slice(0, 3).map((p) => {
              const info = seoProjectStatusConfig[p.status] || { className: "", label: p.status };
              return (
                <li key={p.id}>
                  <span className="row-title">{p.name}</span>
                  <span className="client-detail-mini-list-right">
                    <span className={`badge ${info.className}`}>{info.label}</span>
                    <span className="muted">{p.progress}%</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No SEO projects yet for this client.</p>
        )}
      </section>

      <section className="panel seo-panel">
        <div className="section-title with-action">
          <div>
            <h2>Latest Updates</h2>
            <p className="muted">Recent notifications across this client's projects.</p>
          </div>
        </div>
        {recentNotifications.length ? (
          <ul className="client-detail-mini-list">
            {recentNotifications.map((n) => (
              <li key={n.id}>
                <span>
                  <span className="row-title">{notificationLabel(n.type)}</span>
                  {!n.isRead && <span className="badge new-update" style={{ marginLeft: 8 }}>New</span>}
                </span>
                <span className="muted">{formatRelativeTime(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No recent updates.</p>
        )}
      </section>
    </div>
  );
}

// ── Projects tab: ONLY the project list, 5 per page ──
function ProjectsTab({ projects, notifications, adminNames, navigate }) {
  const { state } = useApp();
  const promotions = state.promotions || [];

  return (
    <DataTable
      columns={[
        {
          key: "name",
          header: "Project Name",
          render: (p) => (
            <button
              type="button"
              className="link-action row-title-link"
              onClick={() => navigate(`/projects/${withSlug(p.id, p.name)}`)}
            >
              {p.name}
            </button>
          ),
        },
        {
          key: "admin",
          header: "Assigned Admin",
          render: () =>
            adminNames.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {adminNames.map((n) => <span key={n} className="badge admin">{n}</span>)}
              </div>
            ) : (
              <span className="badge unassigned">Unassigned</span>
            ),
        },
        {
          key: "status",
          header: "Status",
          cardGroup: "top",
          render: (p) => {
            const status = mockProjectStatus(p, promotions);
            const info = mockProjectStatusConfig[status];
            return <span className={`badge ${info.className}`}>{info.label}</span>;
          },
        },
        {
          key: "deadline",
          header: "Deadline",
          cardGroup: "top",
          render: (p) => <DeadlineCell date={mockProjectDeadline(p)} />,
        },
        {
          key: "updates",
          header: "Updates",
          render: (p) => {
            const unread = notifications.filter((n) => n.projectId === p.id && !n.isRead);
            if (!unread.length) return <span className="muted">—</span>;
            return (
              <span className="badge new-update" title={unread.map((n) => n.title).join(" • ")}>
                {notificationLabel(unread[0].type)}
                {unread.length > 1 ? ` (+${unread.length - 1})` : ""}
              </span>
            );
          },
        },
        {
          key: "options",
          header: "Actions",
          render: (p) => (
            <RowActions previewLabel="View" onPreview={() => navigate(`/projects/${withSlug(p.id, p.name)}`)} />
          ),
        },
      ]}
      data={projects}
      pageSize={5}
      itemLabel="projects"
      emptyMessage="No projects yet for this client."
    />
  );
}

// ── Prototypes tab: separate from Projects, 5 per page ──
function PrototypesTab({ prototypes, navigate }) {
  return (
    <DataTable
      columns={[
        {
          key: "name",
          header: "Prototype Name",
          render: (p) => (
            <>
              <div className="row-title">{p.name}</div>
              {p.description && <div className="row-sub">{p.description}</div>}
            </>
          ),
        },
        { key: "type", header: "Type", render: (p) => <PrototypeTypeBadge type={p.type} /> },
        { key: "status", header: "Status", render: (p) => <PrototypeStatusBadge status={p.status} /> },
        { key: "createdAt", header: "Created", render: (p) => formatDate(p.createdAt) },
        {
          key: "options",
          header: "Actions",
          render: (p) => (
            <RowActionsMenu
              previewLabel="Live Preview"
              onPreview={() => openPrototype(p)}
              extraItems={[
                { key: "versions", label: "Versions", icon: "history", onClick: () => navigate(`/prototype/${p.id}/versions`) },
              ]}
            />
          ),
        },
      ]}
      data={prototypes}
      pageSize={5}
      itemLabel="prototypes"
      emptyMessage="No prototypes yet for this client."
    />
  );
}

// ── SEO tab: this client's running SEO projects, clean list ──
function SeoTab({ seoProjects, navigate }) {
  const { state } = useApp();
  const keywords = state.seoKeywords || [];
  const backlinks = state.seoBacklinks || [];

  return (
    <DataTable
      columns={[
        {
          key: "name",
          header: "Project Name",
          render: (p) => (
            <button type="button" className="link-action row-title-link" onClick={() => navigate(`/seo/${p.id}`)}>
              {p.name}
            </button>
          ),
        },
        {
          key: "status",
          header: "SEO Status",
          cardGroup: "top",
          render: (p) => {
            const info = seoProjectStatusConfig[p.status] || { className: "", label: p.status };
            return <span className={`badge ${info.className}`}>{info.label}</span>;
          },
        },
        {
          key: "progress",
          header: "Progress",
          cardGroup: "top",
          render: (p) => (
            <div className="seo-progress-row seo-table-progress">
              <div className="seo-progress-track">
                <div className="seo-progress-fill" style={{ width: `${p.progress}%` }} />
              </div>
              <span className="seo-progress-value">{p.progress}%</span>
            </div>
          ),
        },
        {
          key: "latestUpdate",
          header: "Latest Update",
          render: (p) => <span className="muted-data">Updated {formatRelativeTime(p.updatedAt)}</span>,
        },
        {
          key: "indicators",
          header: "Keywords / Backlinks",
          render: (p) => {
            const kw = keywords.filter((k) => k.seoProjectId === p.id).length;
            const bl = backlinks.filter((b) => b.seoProjectId === p.id).length;
            return (
              <div className="seo-indicator-group">
                <span className="badge type" title="Tracked keywords"><FaBullseye size={11} /> {kw}</span>
                <span className="badge type" title="Backlinks"><FaLink size={11} /> {bl}</span>
                <button
                  type="button"
                  className="badge type seo-indicator-link"
                  title="View SEO reports"
                  onClick={() => navigate("/seo/reports")}
                >
                  <FaRegFileAlt size={11} /> Reports
                </button>
              </div>
            );
          },
        },
        {
          key: "options",
          header: "Actions",
          render: (p) => <RowActions previewLabel="View" onPreview={() => navigate(`/seo/${p.id}`)} />,
        },
      ]}
      data={seoProjects}
      pageSize={5}
      itemLabel="SEO projects"
      emptyMessage="No SEO projects running for this client."
    />
  );
}