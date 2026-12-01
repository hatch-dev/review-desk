import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { withSlug } from "../utils/helpers";
import DataTable, { RowActions } from "../components/DataTable";
import { StatusBadge, TypeBadge } from "../components/Badges";
import Icon from "../components/Icon";
import { FaArrowLeft } from "react-icons/fa";
import { FaFolderOpen } from "react-icons/fa";
import { RiArrowRightLine } from "react-icons/ri";
import { HiOutlineSpeakerphone } from "react-icons/hi";
import { FaRegClock } from "react-icons/fa";
import { FaRegCheckCircle } from "react-icons/fa";
import { FaRegPaperPlane } from "react-icons/fa";
import { CiCalendar } from "react-icons/ci";
import { FaPlus, FaBolt, FaRegUser } from "react-icons/fa";
import { IoSearch, IoClose } from "react-icons/io5";

const ADMIN_ROLES = ["admin", "super_admin"];

// All react-icons in this file render at a fixed 100x100 box.
const ICON_SIZE = { width: 30, height: 30 };

// Splits a date into { day, month } for the compact schedule badge, e.g. { day: "10", month: "JUL" }
function scheduleParts(value) {
  if (!value) return null;
  const d = new Date(String(value).slice(0, 10) + "T00:00:00");
  if (isNaN(d.getTime())) return null;
  return {
    day: new Intl.DateTimeFormat("en-IN", { day: "2-digit" }).format(d),
    month: new Intl.DateTimeFormat("en-IN", { month: "short" }).format(d).toUpperCase(),
  };
}

export default function DashboardPage({ roleView }) {
  const { state, loadProjects, loadPromotions, loadCampaigns, loadVersionsForPromotions, loadTypes } = useApp();
  const { getVisibleProjects, getProjectPromotions, getProjectCampaigns, getProject, getCampaign } = useSelectors();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);

  const role = roleView || state.session?.role;
  const isAdmin = ADMIN_ROLES.includes(role);
  const isSuperAdmin = role === "super_admin";

  // Project filter (admin/super_admin only) — lets admins with many projects
  // quickly search for one and scope the "Upcoming Promotions" table to it.
  const [projectFilter, setProjectFilter] = useState("all");
  const [projectQuery, setProjectQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);

  // Phones (<768px) get grid-only Upcoming Promotions; tracks resizes/rotation.
  const [isPhone, setIsPhone] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e) => setIsPhone(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const filterRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (filterRef.current && !filterRef.current.contains(e.target)) {
        setFilterOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    Promise.all([loadProjects(), loadPromotions(), loadCampaigns(), loadTypes()])
      .then(async ([, promos]) => {
        const ids = promos.map(p => p.id);
        if (ids.length) await loadVersionsForPromotions(ids);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const projects = getVisibleProjects();
  const promotions = getProjectPromotions(null);
  const campaigns = getProjectCampaigns(null);
  const pending = promotions.filter((p) => p.status === "Pending Approval").length;
  const revisions = promotions.filter((p) => p.status === "Revision Required").length;
  const approved = promotions.filter((p) => p.status === "Approved").length;
  const published = promotions.filter((p) => p.status === "Published").length;

  const selectedProject = isAdmin && projectFilter !== "all"
    ? projects.find((p) => String(p.id) === String(projectFilter))
    : null;

  // Scope the "Upcoming Promotions" table to the selected/searched project;
  // everything else on the dashboard (stat cards, feedback) stays global.
  const scopedPromotions = selectedProject ? getProjectPromotions(selectedProject.id) : promotions;
  const upcoming = scopedPromotions.slice(0, 5);

  const filteredProjectOptions = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    const list = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [projects, projectQuery]);

  const handleSelectProject = (id) => {
    setProjectFilter(id);
    setFilterOpen(false);
    setProjectQuery("");
  };

  const greetingName = {
    super_admin: "Super Admin",
    admin: "Admin",
    client: state.session?.name || "Client",
  }[role] || "there";

  const dashboardDesc = "Here's what's happening with your promotions today.";

  const stats = [
    {
      key: "projects",
      label: "Projects",
      value: projects.length,
      sub: "Total Projects",
      icon: <FaFolderOpen style={ICON_SIZE} />,
      color: "#fff",
      backgroundColor: "#12a5c3",
      onClick: () => navigate("/projects"),
    },
    {
      key: "campaigns",
      label: "Campaigns",
      value: campaigns.length,
      sub: "Total Campaigns",
      icon: <HiOutlineSpeakerphone style={ICON_SIZE} />,
      backgroundColor: "#0d93ac",
      color: "#fff",
      onClick: () => navigate("/campaigns"),
    },
    {
      key: "pending",
      label: "Pending",
      value: pending,
      sub: "Pending Approvals",
      icon: <FaRegClock style={ICON_SIZE} />,
      backgroundColor: "#dc9a1f",
      color: "#fff",
    },
    {
      key: "approved",
      label: "Approved",
      value: approved,
      sub: "Approved Promotions",
      icon: <FaRegCheckCircle style={ICON_SIZE} />,
      backgroundColor: "#2fae6b",
      color: "#fff",
    },
    {
      key: "published",
      label: "Published",
      value: published,
      sub: "Published Campaigns",
      icon: <FaRegPaperPlane style={ICON_SIZE} />,
      color: "#fff",
      backgroundColor: "#7c6cf0",
    },
  ];

  if (loading) return <div className="empty">Loading dashboard…</div>;

  return (
    <>
      <section className="page-head welcome-head">
        <div>
          <h1>Welcome back, {greetingName}! </h1>
          <p className="muted">{dashboardDesc}</p>
        </div>
        <div className="toolbar">
          {isAdmin && (
            <div className="project-filter" ref={filterRef}>
              <button
                type="button"
                className={`project-filter-trigger${selectedProject ? " active" : ""}`}
                onClick={() => setFilterOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={filterOpen}
              >
                <Icon name="filter" />
                <span className="project-filter-label">
                  {selectedProject ? selectedProject.name : "All Projects"}
                </span>
                {selectedProject && (
                  <span
                    className="project-filter-clear"
                    role="button"
                    aria-label="Clear project filter"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectProject("all");
                    }}
                  >
                    <IoClose />
                  </span>
                )}
              </button>

              {filterOpen && (
                <div className="project-filter-panel" role="listbox">
                  <div className="project-filter-search">
                    <IoSearch />
                    <input
                      autoFocus
                      type="text"
                      placeholder="Search projects…"
                      value={projectQuery}
                      onChange={(e) => setProjectQuery(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setFilterOpen(false)}
                    />
                  </div>
                  <div className="project-filter-list">
                    <div
                      className={`project-filter-option${projectFilter === "all" ? " selected" : ""}`}
                      role="option"
                      aria-selected={projectFilter === "all"}
                      onClick={() => handleSelectProject("all")}
                    >
                      All Projects
                    </div>
                    {filteredProjectOptions.map((p) => (
                      <div
                        key={p.id}
                        className={`project-filter-option${String(projectFilter) === String(p.id) ? " selected" : ""}`}
                        role="option"
                        aria-selected={String(projectFilter) === String(p.id)}
                        onClick={() => handleSelectProject(p.id)}
                      >
                        {p.name}
                      </div>
                    ))}
                    {filteredProjectOptions.length === 0 && (
                      <div className="project-filter-empty">No projects found.</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {isSuperAdmin && (
            <button className="btn secondary" onClick={() => navigate("/admins")}>
              <Icon name="dashboard" />Manage Admins
            </button>
          )}

        </div>
      </section>

      <section className="dashboard-grid dashboard-home-grid">
        {stats.map((s) => (
          <div
            className={`stat-card${s.onClick ? " clickable" : ""}`}
            key={s.key}
            onClick={s.onClick}
            role={s.onClick ? "button" : undefined}
            tabIndex={s.onClick ? 0 : undefined}
          >
            <div className="stat-card-top">
              <div className="icon-label">
                <span className="stat-icon" style={{ background: s.backgroundColor, color: s.color }}>
                  {s.icon}
                </span>
                <span className="stat-label" >{s.label}</span>
              </div>
              {s.onClick && (
                <span className="stat-arrow"><RiArrowRightLine style={ICON_SIZE} /></span>
              )}
            </div>

            <strong className="stat-value">{s.value}</strong>
            <span className="stat-sub">{s.sub}</span>
          </div>
        ))}

        <div className="dashboard-main">
          <div className="section-title with-action">
            <div>
              <h2><span className="title-icon"><CiCalendar size={100} /></span>Upcoming Promotions</h2>
              <p className="muted">
                {selectedProject
                  ? <>Scheduled promotions for <strong>{selectedProject.name}</strong>.</>
                  : "Your scheduled promotions at a glance."}
              </p>
            </div>
            <button className="btn secondary small" onClick={() => navigate("/calendar")}>View All</button>
          </div>
          <div style={{ marginTop: "14px" }}>
            <DataTable
              columns={[
                {
                  key: "scheduled",
                  header: <>Scheduled<br />Date</>,
                  width: "84px",
                  hideCardLabel: true,
                  cardGroup: "top",
                  render: (promo) => {
                    const parts = scheduleParts(promo.scheduledDate);
                    if (!parts) return <span className="muted">—</span>;
                    return (
                      <span className="date-chip">
                        <span className="day">{parts.day}</span>
                        <span className="month">{parts.month}</span>
                      </span>
                    );
                  },
                },
                {
                  key: "project",
                  header: "Project",
                  render: (promo) => {
                    const project = getProject(promo.projectId);
                    return <span className="muted-data">{project?.name || "—"}</span>;
                  },
                },
                {
                  key: "campaign",
                  header: "Campaign",
                  render: (promo) => {
                    const campaign = promo.campaignId ? getCampaign(promo.campaignId) : null;
                    return <span className="muted-data">{campaign?.name || "—"}</span>;
                  },
                },
                {
                  key: "title",
                  header: "Promotion Title",
                  render: (promo) => <span className="row-title">{promo.title}</span>,
                },
                { key: "type", header: "Type", cardGroup: "top", render: (promo) => <TypeBadge type={promo.type} /> },
                { key: "status", header: "Status", cardGroup: "bottom", render: (promo) => <StatusBadge status={promo.status} /> },
                {
                  key: "options",
                  header: "Actions",
                  cardGroup: "bottom",
                  render: (promo) => (
                    <RowActions
                      previewLabel={isAdmin ? "Preview" : "Review"}
                      onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                    />
                  ),
                },
              ]}
              data={upcoming}
              itemLabel="promotions"
              // Phones: grid (card) view only, no toggle. Tablet/desktop (≥768px,
              // e.g. 1280px): List view + Grid view toggle as usual.
              view={isPhone ? "grid" : undefined}
              hideViewToggle={isPhone}
              emptyMessage={
                selectedProject
                  ? `No upcoming promotions for "${selectedProject.name}".`
                  : "No upcoming promotions."
              }
            />
          </div>
        </div>
      </section>
      <p>
       
      </p>
    </>
  );
}