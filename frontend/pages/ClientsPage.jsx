import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useApp, clientTypeConfig } from "../context/AppContext";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";
import { imageUrl } from "../services/api";

export default function ClientsPage() {
  const { state, loadClients, loadProjects, loadPromotions, deleteClient, toggleClientNotifications } = useApp();
  const navigate = useNavigate();
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [notifSavingId, setNotifSavingId] = useState(null);

  const handleToggleClientNotifications = async (client, enabled) => {
    if (notifSavingId === client.id || enabled === (client.notificationsEnabled !== false)) return;
    setNotifSavingId(client.id);
    try {
      await toggleClientNotifications(client.id, enabled);
    } catch (e) {
      alert(e.message);
    } finally {
      setNotifSavingId(null);
    }
  };

  // debounce
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  //  FIX 1: correct filtering source
  const clients = state.clients.filter((c) => {
    const value = debounced.toLowerCase().trim();


    return (
      c.name?.toLowerCase().includes(value) ||
      c.email?.toLowerCase().includes(value) ||
      c.company?.toLowerCase().includes(value)
    );


  });

  useEffect(() => {
    Promise.all([loadClients(), loadProjects(), loadPromotions()])
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (clientId) => {
  const client = state.clients.find((c) => c.id === clientId);
  if (!client) return;
  if (!(await confirmDelete(`Delete client "${client.name}" and remove their assignments?`))) return;
  try {
    await deleteClient(clientId);
    successAlert("Client deleted!", `"${client.name}" has been removed.`);
  } catch (e) {
    alert(e.message);
  }
};

  if (loading) return <div className="empty">Loading clients…</div>;

  return (
    <> <section className="page-head"> <div> <h1>Clients</h1> <p className="muted">Add client users, then assign their email to specific projects.</p> </div>
      <button className="btn" onClick={() => setModal({ type: "client" })}> <Icon name="plus" /> Client </button> </section>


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
        onRowClick={(client) => navigate(`/clients/${client.id}`)}
        columns={[
          {
            key: "name",
            header: "Client Name",
            render: (client) => (
              <>
                <button
                  type="button"
                  className="row-title-nav"
                  onClick={() => navigate(`/clients/${client.id}`)}
                >
                  {client.logo && (
                    <img
                      src={imageUrl(client.logo)}
                      alt=""
                      style={{ width: 28, height: 28, objectFit: "cover", border: "1px solid #e2e8f0" }}
                    />
                  )}
                  {client.name}
                </button>
                {client.company && <div className="row-sub">{client.company}</div>}
              </>
            ),
          },
          { key: "email", header: "Email", render: (client) => client.email },
          {
            key: "admin",
            header: "Assigned Admin(s)",
            render: (client) => {
              const names = client.adminNames?.length ? client.adminNames : (client.adminName ? [client.adminName] : []);
              if (!names.length) return <span className="badge unassigned">Unassigned</span>;
              return (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  {names.map((n) => <span key={n} className="badge admin">{n}</span>)}
                </div>
              );
            },
          },
          {
            key: "clientType",
            header: "Type",
            render: (client) => {
              const info = clientTypeConfig[client.clientType || "none"];
              return <span className={`badge ${info.className}`}>{info.label}</span>;
            },
          },
          {
            key: "projects",
            header: "Projects",
            render: (client) => {
              // A project can be assigned to multiple clients — match on the
              // new clientIds relation as well as the legacy clientUsers list.
              const assigned = state.projects.filter(
                (p) => p.clientIds?.includes(client.id) || p.clientUsers?.includes(client.email)
              );
              if (!assigned.length) return <span className="muted">—</span>;
              return <span>{assigned.map((p) => p.name).join(", ")}</span>;
            },
          },
          {
            key: "promotions",
            header: "Promotions",
            render: (client) => {
              const projectIds = new Set(
                state.projects
                  .filter((p) => p.clientIds?.includes(client.id) || p.clientUsers?.includes(client.email))
                  .map((p) => p.id)
              );
              // hide Draft promotions for client role
              return state.promotions.filter((p) => {
                if (state.session?.role === "client" && p.status === "Draft") return false;
                return projectIds.has(p.projectId);
              }).length;
            },
          },
          {
            key: "emailNotifications",
            header: "Email Notifications",
            render: (client) => {
              const enabled = client.notificationsEnabled !== false;
              const saving = notifSavingId === client.id;
              return (
                <div
                  className={`notif-toggle ${enabled ? "is-on" : "is-off"} ${saving ? "is-saving" : ""}`}
                  role="group"
                  aria-label={`Email notifications for ${client.name}`}
                >
                  <button
                    type="button"
                    className={`notif-toggle-opt ${enabled ? "active" : ""}`}
                    onClick={() => handleToggleClientNotifications(client, true)}
                    disabled={saving}
                  >
                    ON
                  </button>
                  <button
                    type="button"
                    className={`notif-toggle-opt ${!enabled ? "active" : ""}`}
                    onClick={() => handleToggleClientNotifications(client, false)}
                    disabled={saving}
                  >
                    OFF
                  </button>
                  <span className="notif-toggle-pill" aria-hidden="true" />
                </div>
              );
            },
          },
          {
            key: "options",
            header: "Actions",
            render: (client) => (
              <RowActionsMenu
                previewLabel="View"
                onPreview={() => navigate(`/clients/${client.id}`)}
                onEdit={() => setModal({ type: "client", context: { id: client.id } })}
                onDelete={() => handleDelete(client.id)}
              />
            ),
          },
        ]}
        data={clients}
        itemLabel="clients"
        emptyMessage={search ? "No matching clients found." : "No clients yet."}
      />

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => { setModal(null); loadClients(); }}
        />
      )}
    </>
  );
}