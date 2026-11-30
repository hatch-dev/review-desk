import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import PrototypeReview from "./PrototypeReview";
import { PrototypeCard, PrototypeStatusBadge, PrototypeTypeBadge, openPrototype } from "../components/prototype/PrototypeCard";
import { FaArrowLeft } from "react-icons/fa6";
import { IoSearch } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";
import { formatDate, idFromParam } from "../utils/helpers";

// A single client's Prototypes — prototypes are their own workstream now,
// completely separate from Projects/Campaigns/Promotions.
export default function ClientPrototypesPage() {
  const { clientId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const { state, loadClients, loadPrototypes, deletePrototype, isAdminRole } = useApp();
  const { getClient, getClientPrototypes } = useSelectors();
  const navigate = useNavigate();

  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState("grid"); // "grid" | "list"
  const [reviewing, setReviewing] = useState(null);

  useEffect(() => {
    Promise.all([loadClients(), loadPrototypes({ clientId: parsedClientId })])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [clientId]);

  const isAdmin = isAdminRole(state.session?.role);
  const client = getClient(parsedClientId);
  const allPrototypes = getClientPrototypes(parsedClientId);

  const prototypes = allPrototypes.filter((p) => {
    const value = search.toLowerCase();
    return p.name.toLowerCase().includes(value) || p.description?.toLowerCase().includes(value);
  });

  const handleDelete = async (prototypeId) => {
    const prototype = state.prototypes.find((p) => p.id === prototypeId);
    if (!prototype) return;
    if (!(await confirmDelete(`Delete prototype "${prototype.name}"? This cannot be undone.`))) return;
    try {
      await deletePrototype(prototypeId);
      successAlert("Prototype deleted!", `"${prototype.name}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading prototypes…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;

  const emptyMessage =
    allPrototypes.length === 0
      ? 'No prototypes yet for this client. Click "Add Prototype" to create the first one.'
      : "No prototypes match your search.";

  return (
    <>
      <section className="page-head">
        <div>
          <h1>{client.name}</h1>
          <p className="muted">{client.company ? `${client.company} · ` : ""}Prototypes</p>
        </div>
        <div className="toolbar">
          <button className="btn secondary" onClick={() => navigate("/prototype")}>
            <span><FaArrowLeft /></span> Prototypes
          </button>
          {isAdmin && (
            <button className="btn" onClick={() => setModal({ type: "prototype", context: { clientId: parsedClientId } })}>
              <Icon name="plus" /> Add Prototype
            </button>
          )}
        </div>
      </section>

      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search by name or description..."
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
            {
              key: "createdAt",
              header: "Created",
              render: (p) => formatDate(p.createdAt),
            },
            {
              key: "options",
              header: "Actions",
              render: (p) => (
                <RowActionsMenu
                  previewLabel="Live Preview"
                  onPreview={() => openPrototype(p)}
                  onEdit={isAdmin ? () => setModal({ type: "prototype", context: { id: p.id } }) : undefined}
                  onDelete={isAdmin ? () => handleDelete(p.id) : undefined}
                  extraItems={[
                    { key: "review", label: "Review", icon: "message", onClick: () => setReviewing(p) },
                  ]}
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
                <PrototypeCard
                  key={p.id}
                  p={p}
                  isAdmin={isAdmin}
                  onEdit={() => setModal({ type: "prototype", context: { id: p.id } })}
                  onDelete={() => handleDelete(p.id)}
                  onReview={() => setReviewing(p)}
                />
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
          onClose={() => setModal(null)}
        />
      )}

      {reviewing && (
        <PrototypeReview prototype={reviewing} onClose={() => setReviewing(null)} />
      )}
    </>
  );
}
