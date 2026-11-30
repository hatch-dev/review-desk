import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import Modal from "../components/Modal";
import AddExistingSeoClientModal from "../components/AddExistingSeoClientModal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";
import { imageUrl } from "../services/api";
import { useDocumentHead } from "../hooks/useDocumentHead";
import { formatDate } from "../utils/helpers";

// Square initials avatar shown when a client has no uploaded logo — mirrors
// the letter/logo tiles in the "List of SEO clients" reference design.
function SeoClientAvatar({ client }) {
  if (client.logo) {
    return <img src={imageUrl(client.logo)} alt="" className="seo-client-avatar-img" />;
  }
  const initial = (client.name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span className="seo-client-avatar">{initial}</span>;
}

// "+ Add Client" split button. "Add Existing Client" opens the picker over
// the main Clients database; "Add New Client" opens the normal client
// creation form (flagged so the client is auto-linked to the SEO Dashboard
// once created). Neither ever adds every client — only what the user
// explicitly picks/creates.
function AddClientButton({ onAddExisting, onAddNew }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onEscape = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  return (
    <div className="seo-add-client" ref={wrapRef}>
      <button
        type="button"
        className="btn seo-add-client-btn"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="plus" /> Add Client
        <span className={`seo-add-client-chevron ${open ? "open" : ""}`}>
          <Icon name="chevronDown" />
        </span>
      </button>

      {open && (
        <div className="seo-add-client-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="seo-add-client-item"
            onClick={() => { setOpen(false); onAddExisting(); }}
          >
            <Icon name="users" />
            Add Existing Client
          </button>
          <button
            type="button"
            role="menuitem"
            className="seo-add-client-item"
            onClick={() => { setOpen(false); onAddNew(); }}
          >
            <Icon name="plus" />
            Add New Client
          </button>
        </div>
      )}
    </div>
  );
}

export default function SeoClientsPage() {
  const { state, loadSeoClients, linkSeoClients, deleteClient } = useApp();
  const navigate = useNavigate();
  const [modal, setModal] = useState(null);
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  useDocumentHead("SEO Dashboard", "Manage your clients and their SEO projects.");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    loadSeoClients().catch(console.error).finally(() => setLoading(false));
  }, []);

  // This IS the SEO Dashboard client list — the server already filtered it
  // down to only clients explicitly added here. Never `state.clients`.
  const clients = (state.seoClients || []).filter((c) => {
    const value = debounced.toLowerCase().trim();
    if (!value) return true;
    return (
      c.name?.toLowerCase().includes(value) ||
      c.email?.toLowerCase().includes(value) ||
      c.company?.toLowerCase().includes(value)
    );
  });

  // Opens the dedicated SEO Client → Projects page (item 2 of the SEO
  // hierarchy), scoped to just this client's projects.
  const openClientSeo = (client) => navigate(`/seo/clients/${client.id}`);

  const handleDelete = async (clientId) => {
    const client = state.seoClients.find((c) => c.id === clientId);
    if (!client) return;
    if (!(await confirmDelete(`Delete client "${client.name}" and remove their assignments?`))) return;
    try {
      await deleteClient(clientId);
      await loadSeoClients();
      successAlert("Client deleted!", `"${client.name}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading clients…</div>;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>SEO Dashboard</h1>
          <p className="muted">Manage your clients and their SEO projects.</p>
        </div>
        <AddClientButton
          onAddExisting={() => setShowAddExisting(true)}
          onAddNew={() => setModal({ type: "client", context: { seoClient: true } })}
        />
      </section>

      <h3 className="seo-clients-subheading">List of SEO clients</h3>

      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search clients by name or email..."
          value={search}
          onInput={(e) => setSearch(e.target.value)}
        />
      </div>

      <DataTable
        onRowClick={openClientSeo}
        columns={[
          {
            key: "name",
            header: "Client Name",
            render: (client) => (
              <>
                <button type="button" className="row-title-nav" onClick={() => openClientSeo(client)}>
                  <SeoClientAvatar client={client} />
                  {client.name}
                </button>
                {client.company && <div className="row-sub">{client.company}</div>}
              </>
            ),
          },
          { key: "email", header: "Email", render: (client) => client.email },
          {
            key: "projects",
            header: "Total Projects",
            render: (client) => {
              const count = client.seoProjectsCount || 0;
              return (
                <button
                  type="button"
                  className="badge published seo-project-count"
                  onClick={(e) => { e.stopPropagation(); openClientSeo(client); }}
                  title={`View ${client.name}'s SEO projects`}
                >
                  {count} {count === 1 ? "Project" : "Projects"}
                </button>
              );
            },
          },
          { key: "createdAt", header: "Created Date", render: (client) => formatDate(client.createdAt) },
          {
            key: "options",
            header: "Action",
            render: (client) => (
              <RowActionsMenu
                previewLabel="View"
                onPreview={() => openClientSeo(client)}
                onEdit={() => setModal({ type: "client", context: { id: client.id } })}
                onDelete={() => handleDelete(client.id)}
              />
            ),
          },
        ]}
        data={clients}
        itemLabel="clients"
        pageSize={10}
        hideViewToggle
        emptyMessage={search ? "No matching clients found." : "No clients added to the SEO Dashboard yet."}
      />

      {showAddExisting && (
        <AddExistingSeoClientModal onClose={() => setShowAddExisting(false)} />
      )}

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={async () => {
            setModal(null);
            await loadSeoClients();
          }}
        />
      )}
    </>
  );
}
