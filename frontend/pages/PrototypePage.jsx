import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch, IoLayersOutline } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";
import { formatDate } from "../utils/helpers";

// Prototypes page — a simple list of prototype "shells" (Name, Description,
// Client). Versions (the actual HTML/URL/Image/PDF content, one prototype
// can have many) live on their own page, opened via "View Version".
export default function PrototypePage() {
  const { state, loadClients, loadPrototypes, deletePrototype, isAdminRole } = useApp();
  const { getClientPrototypes, getClient } = useSelectors();
  const navigate = useNavigate();

  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState("grid"); // "grid" | "list"

  useEffect(() => {
    Promise.all([loadClients(), loadPrototypes()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const isAdmin = isAdminRole(state.session?.role);

  // all prototypes visible to this user, across clients
  const allPrototypes = getClientPrototypes(null);

  const q = search.trim().toLowerCase();
  const prototypes = allPrototypes.filter((p) => {
    const clientName = getClient(p.clientId)?.name || "";
    return (
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.description?.toLowerCase().includes(q) ||
      clientName.toLowerCase().includes(q)
    );
  });

  const goToVersions = (p) => navigate(`/prototype/${p.id}/versions`);

  const handleDelete = async (prototypeId) => {
    const prototype = state.prototypes.find((p) => p.id === prototypeId);
    if (!prototype) return;
    if (!(await confirmDelete(`Delete prototype "${prototype.name}"? This will remove all of its versions too. This cannot be undone.`))) return;
    try {
      await deletePrototype(prototypeId);
      successAlert("Prototype deleted!", `"${prototype.name}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading prototypes…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;

  const emptyMessage =
    allPrototypes.length === 0
      ? 'No prototypes yet. Click "Add Prototype" to create the first one.'
      : "No prototypes match your search.";

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Prototypes</h1>
          <p className="muted">Prototypes and their versions, separate from Projects.</p>
        </div>

        {isAdmin && (
          <button className="btn" onClick={() => setModal({ type: "prototype" })}>
            <Icon name="plus" /> Add Prototype
          </button>
        )}
      </section>

      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search prototype..."
          value={search}
          onInput={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="data-table-view-toggle">
        <button type="button" className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
          List view
        </button>
        <button type="button" className={view === "grid" ? "active" : ""} onClick={() => setView("grid")}>
          Grid view
        </button>
      </div>

      {view === "list" ? (
        <DataTable
          hideViewToggle
          view="list"
          onRowClick={(p) => goToVersions(p)}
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
            { key: "client", header: "Client", render: (p) => getClient(p.clientId)?.name || "—" },
            { key: "createdAt", header: "Created", render: (p) => formatDate(p.createdAt) },
            {
              key: "options",
              header: "Actions",
              render: (p) => (
                <RowActionsMenu
                  previewLabel="View Version"
                  onPreview={() => goToVersions(p)}
                  onEdit={isAdmin ? () => setModal({ type: "prototype", context: { id: p.id } }) : undefined}
                  onDelete={isAdmin ? () => handleDelete(p.id) : undefined}
                />
              ),
            },
          ]}
          data={prototypes}
          itemLabel="prototypes"
          emptyMessage={emptyMessage}
        />
      ) : (
        <div className="panel proto-grid-wrap">
          {prototypes.length ? (
            <div className="proto-grid">
              {prototypes.map((p) => (
                <div className="proto-card proto-card-simple" key={p.id} onClick={() => goToVersions(p)}>
                  <div className="proto-card-body">
                    <div className="proto-card-title-row">
                      <span className="proto-card-title" title={p.name}>{p.name}</span>
                      <span className="proto-card-title-actions">
                        <span className="proto-card-date">{formatDate(p.createdAt)}</span>
                        {isAdmin && (
                          <RowActionsMenu
                            onEdit={() => setModal({ type: "prototype", context: { id: p.id } })}
                            onDelete={() => handleDelete(p.id)}
                          />
                        )}
                      </span>
                    </div>

                    <div className="proto-card-project">{getClient(p.clientId)?.name || "—"}</div>
                    {p.description && <div className="proto-card-desc">{p.description}</div>}
                    <div className="buttons-actions">
                      <div className="proto-card-btn-row">
                        <button
                          type="button"
                          className="btn proto-live-btn-full"
                          onClick={(e) => { e.stopPropagation(); goToVersions(p); }}
                        >
                          <IoLayersOutline size={16} /> View Version
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">{emptyMessage}</div>
          )}
          {prototypes.length > 0 && (
            <div className="data-table-footer">
              <span className="muted data-table-count">
                Showing {prototypes.length} of {allPrototypes.length} prototypes
              </span>
            </div>
          )}
        </div>
      )}

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => {
            setModal(null);
            loadClients();
            loadPrototypes();
          }}
        />
      )}
    </>
  );
}