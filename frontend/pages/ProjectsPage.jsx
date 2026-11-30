import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { withSlug } from "../utils/helpers";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";

export default function ProjectsPage() {
  const { state, loadProjects, loadPromotions, deleteProject } = useApp();
  const { getVisibleProjects, getProjectPromotions, getProjectTodayPromotions } = useSelectors();
  const navigate = useNavigate();
  const isAdmin = ["admin", "super_admin"].includes(state.session?.role);
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const allProjects = getVisibleProjects();

  const projects = allProjects.filter((p) => {
    const value = search.toLowerCase();

    return (
      p.name.toLowerCase().includes(value) ||
      p.description?.toLowerCase().includes(value) ||
      p.client?.toLowerCase().includes(value)
    );
  });

  useEffect(() => {
    Promise.all([loadProjects(), loadPromotions()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (projectId) => {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return;
  if (!(await confirmDelete(`Delete project "${project.name}" and all its promotions?`))) return;
  try {
    await deleteProject(projectId);
    successAlert("Project deleted!", `"${project.name}" has been removed.`);
  } catch (e) {
    alert(e.message);
  }
};

  if (loading) return <div className="empty">Loading projects…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">Client workspaces with promotions, versions, and approval history.</p>
        </div>

        {["admin", "super_admin"].includes(state.session?.role) && (
          <button className="btn" onClick={() => setModal({ type: "project" })}>
            <Icon name="plus" /> New Project
          </button>
        )}

      </section>
      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search..."
          value={search}
          onInput={(e) => setSearch(e.target.value)}
        />
      </div>
      <DataTable
        onRowClick={(p) => navigate(`/projects/${withSlug(p.id, p.name)}`)}
        rowClassName={(p) => (getProjectTodayPromotions(p.id).length > 0 ? "project-row-today" : "")}
        columns={[
          {
            key: "name",
            header: "Project Name",
            render: (p) => (
              <>
                <div className="row-title">
                  {p.name}
                  {getProjectTodayPromotions(p.id).length > 0 && (
                    <span className="project-today-star" aria-hidden="true" title="Scheduled for today">
                      <Icon name="star" />
                    </span>
                  )}
                </div>
                {p.description && <div className="row-sub">{p.description}</div>}
              </>
            ),
          },
          { key: "client", header: "Client", render: (p) => p.client || "—" },
          { key: "promotions", header: "Promotions", render: (p) => getProjectPromotions(p.id).length },
          {
            key: "pending",
            header: "Pending",
            render: (p) => getProjectPromotions(p.id).filter((pr) => pr.status === "Pending Approval").length,
          },
          {
            key: "options",
            header: "Actions",
            render: (p) => (
              <RowActionsMenu
                previewLabel="View"
                onPreview={() => navigate(`/projects/${withSlug(p.id, p.name)}`)}
                onEdit={isAdmin ? () => setModal({ type: "project", context: { id: p.id } }) : undefined}
                onDelete={isAdmin ? () => handleDelete(p.id) : undefined}
              />
            ),
          },
        ]}
        data={projects}
        // Phones (≤600px) open in card view so no column is cut off; List view stays one tap away.
        defaultView={typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches ? "grid" : "list"}
        itemLabel="projects"
        emptyMessage="No assigned projects."
      />

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}