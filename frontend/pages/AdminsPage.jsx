import { useEffect, useMemo, useState } from "react";
import { useApp, adminAccessLevelOptions } from "../context/AppContext";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { superAdminAPI } from "../services/api";
import { successAlert, confirmDelete } from "../utils/alerts";
import { formatDate } from "../utils/helpers";
import { IoSearch } from "react-icons/io5";
import { FaUserShield, FaUsers, FaUserCheck, FaUserClock } from "react-icons/fa";
import { PiListChecksBold } from "react-icons/pi";
import { MdOutlineHistory, MdOutlinePieChart } from "react-icons/md";

function initials(name = "") {
  return name.trim().charAt(0).toUpperCase() || "?";
}

// Small colored badge for an admin's Access Level, reusing the same
// value/label pairs the "Access Level" dropdown is built from.
function AccessLevelBadge({ accessLevel }) {
  const opt = adminAccessLevelOptions.find((o) => o.value === accessLevel);
  if (!opt) return <span className="muted">—</span>;
  return <span className={`badge access-level ${opt.className}`}>{opt.label}</span>;
}

// Stat card + section icons all read their size from here, change once to resize everywhere
const ICON_SIZE = { width: 20, height: 20 };
const SECTION_ICON_SIZE = { width: 22, height: 22 };

// Turns a timestamp into "2 mins ago" / "3 hours ago" / "5 days ago"
function timeAgo(value) {
  if (!value) return "—";
  const then = new Date(value).getTime();
  if (isNaN(then)) return "—";
  const diffMs = Date.now() - then;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// ── Create / Edit Admin modal — also where clients get assigned to this admin ──
function AdminModal({ admin, clients, onClose, onSaved }) {
  const isEdit = Boolean(admin);
  const initialClientIds = useMemo(
    () => clients.filter((c) => c.adminId === admin?.id || c.adminIds?.includes(admin?.id)).map((c) => c.id),
    [clients, admin]
  );

  const [name, setName] = useState(admin?.name || "");
  const [email, setEmail] = useState(admin?.email || "");
  const [password, setPassword] = useState("");
  const [accessLevel, setAccessLevel] = useState(admin?.accessLevel || adminAccessLevelOptions[0].value);
  const [clientIds, setClientIds] = useState(initialClientIds);
  const [clientSearch, setClientSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggleClient = (id) => {
    setClientIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const visibleClients = clients.filter((c) => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return c.name?.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q);
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      let savedAdmin;
      if (isEdit) {
        const payload = { name: name.trim(), email: email.trim(), accessLevel };
        if (password.trim()) payload.password = password;
        savedAdmin = await superAdminAPI.updateAdmin(admin.id, payload);
      } else {
        savedAdmin = await superAdminAPI.createAdmin({ name: name.trim(), email: email.trim(), password, accessLevel });
      }

      // Diff the client checklist against what this admin already had, only touch what changed.
      // A client can be managed by multiple admins, so assigning/unassigning
      // this admin never disturbs any other admin already on that client.
      const toAssign = clientIds.filter((id) => !initialClientIds.includes(id));
      const toUnassign = initialClientIds.filter((id) => !clientIds.includes(id));
      await Promise.all([
        ...toAssign.map((id) => superAdminAPI.assignClient(id, savedAdmin.id, "assign")),
        ...toUnassign.map((id) => superAdminAPI.assignClient(id, savedAdmin.id, "unassign")),
      ]);

      successAlert(isEdit ? "Admin updated!" : "Admin created!", `"${name}" is ready to go.`);
      onSaved();
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={handleSubmit}>
        <div className="modal-head">
          <h2>{isEdit ? "Edit Admin" : "New Admin"}</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <label className="field">
              <span>Full Name</span>
              <input required placeholder="Enter full name" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span>Access Level</span>
              <select
                name="accessLevel"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
              >
                {adminAccessLevelOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Email Address</span>
              <input required type="email" placeholder="Enter email address" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field wide">
              <span>{isEdit ? <>Password <span className="muted">(leave blank to keep)</span></> : "Password"}</span>
              <input
                required={!isEdit}
                type="password"
                placeholder={isEdit ? "Leave blank to keep current" : "Enter password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            <label className="field wide">
              <span>Assign Clients</span>
              <div className="admin-client-picker">
                <div className="search-box admin-client-picker-search">
                  <i><IoSearch /></i>
                  <input
                    type="text"
                    placeholder="Search clients..."
                    value={clientSearch}
                    onInput={(e) => setClientSearch(e.target.value)}
                  />
                </div>
                <div className="admin-client-picker-list">
                  {visibleClients.length ? (
                    visibleClients.map((c) => (
                      <label key={c.id} className="admin-client-picker-row">
                        <input
                          type="checkbox"
                          checked={clientIds.includes(c.id)}
                          onChange={() => toggleClient(c.id)}
                        />
                        <span className="row-title">{c.name}</span>
                        <span className="muted">{c.email}</span>
                        {(() => {
                          const others = (c.adminNames?.length ? c.adminNames : (c.adminName ? [c.adminName] : []))
                            .filter((_, i) => (c.adminIds?.length ? c.adminIds[i] : c.adminId) !== admin?.id);
                          return others.length ? (
                            <span className="badge unassigned">Also managed by: {others.join(", ")}</span>
                          ) : null;
                        })()}
                      </label>
                    ))
                  ) : (
                    <div className="empty">No clients found.</div>
                  )}
                </div>
              </div>
            </label>
          </div>
        </div>
        {error && <p style={{ color: "var(--danger)", padding: "0 20px 12px", fontSize: "14px" }}>{error}</p>}
        <div className="modal-foot">
          <button className="btn secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="submit" disabled={saving}>
            <Icon name="check" /> {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AdminsPage() {
  const { state, loadProjects } = useApp();
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Clients (still loaded here for the assignment picker + stats + donut)
  const [clients, setClients] = useState([]);
  const [clientsLoading, setClientsLoading] = useState(true);

  // Workspace-wide counts (clients / admins / super admins) for the donut
  const [overview, setOverview] = useState({ admins: 0, superAdmins: 0, clients: 0 });

  // modalAdmin = null + modalOpen true -> create mode, otherwise editing that admin
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAdmin, setModalAdmin] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Admin List search + sort
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  const loadAdmins = async () => {
    try {
      const data = await superAdminAPI.listAdmins();
      setAdmins(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadClients = async () => {
    try {
      const data = await superAdminAPI.listClients();
      setClients(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setClientsLoading(false);
    }
  };

  const loadOverview = async () => {
    try {
      const data = await superAdminAPI.getOverview();
      setOverview(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => { loadAdmins(); loadClients(); loadOverview(); }, []);
  useEffect(() => { if (!state.projects?.length) loadProjects().catch(() => { }); }, []);

  const openCreateModal = () => { setModalAdmin(null); setModalOpen(true); };
  const openEditModal = (admin) => { setModalAdmin(admin); setModalOpen(true); };
  const closeModal = () => setModalOpen(false);

  const handleModalSaved = async () => {
    setModalOpen(false);
    await Promise.all([loadAdmins(), loadClients(), loadOverview()]);
  };

  // ── DELETE ──────────────────────────────────────────────
  const handleDelete = async (id) => {
    if (!(await confirmDelete("Delete this admin? This cannot be undone."))) return;
    setDeletingId(id);
    try {
      await superAdminAPI.deleteAdmin(id);
      setAdmins((prev) => prev.filter((a) => a.id !== id));
      await Promise.all([loadClients(), loadOverview()]);
      successAlert("Admin deleted!");
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  // ── STATS (all derived from real admin/client data, nothing fabricated) ──
  const assignedClients = clients.filter((c) => c.adminId);
  const unassignedClients = clients.filter((c) => !c.adminId);

  const stats = [
    {
      key: "totalAdmins",
      label: "Total Admins",
      value: admins.length,
      sub: "Admin accounts",
      icon: <FaUserShield style={ICON_SIZE} />,
      backgroundColor: "#0d93ac",
      color: "#fff",
    },
    {
      key: "totalClients",
      label: "Total Clients",
      value: clients.length,
      sub: "Across all admins",
      icon: <FaUsers style={ICON_SIZE} />,
      backgroundColor: "#7c6cf0",
      color: "#fff",
    },
    {
      key: "assignedClients",
      label: "Assigned Clients",
      value: assignedClients.length,
      sub: clients.length ? `${Math.round((assignedClients.length / clients.length) * 100)}% of total` : "0% of total",
      icon: <FaUserCheck style={ICON_SIZE} />,
      backgroundColor: "#2fae6b",
      color: "#fff",
    },
    {
      key: "unassignedClients",
      label: "Unassigned Clients",
      value: unassignedClients.length,
      sub: "Awaiting assignment",
      icon: <FaUserClock style={ICON_SIZE} />,
      backgroundColor: "#dc9a1f",
      color: "#fff",
    },
  ];

  // ── ADMIN LIST: search + sort (client-side, no fake data involved) ──
  const visibleAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = admins.filter((a) =>
      !q || a.name?.toLowerCase().includes(q) || a.email?.toLowerCase().includes(q)
    );
    list = [...list].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      return new Date(b.createdAt) - new Date(a.createdAt); // newest first
    });
    return list;
  }, [admins, search, sortBy]);

  // ── RECENT ACTIVITY: real, recently created admins + clients, newest first ──
  const recentActivity = useMemo(() => {
    const adminEvents = admins.map((a) => ({
      id: `admin-${a.id}`,
      name: a.name,
      action: "was added as an admin",
      type: "admin",
      createdAt: a.createdAt,
    }));
    const clientEvents = clients.map((c) => ({
      id: `client-${c.id}`,
      name: c.name,
      action: "was added as a client",
      type: "client",
      createdAt: c.createdAt,
    }));
    return [...adminEvents, ...clientEvents]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 5);
  }, [admins, clients]);

  // ── Workspace overview donut: Clients / Admins / Super Admins ──
  const actualTotal = overview.clients + overview.admins + overview.superAdmins;
  const donutTotal = actualTotal || 1; // avoid divide-by-zero, chart just renders empty
  const clientsPct = (overview.clients / donutTotal) * 100;
  const adminsPct = (overview.admins / donutTotal) * 100;

  if (loading) return <div className="empty">Loading admins…</div>;

  return (
    <div className="admins-page">
      <section className="page-head">
        <div>
          <h1>Admins</h1>
          <p className="muted">Create admin accounts, assign clients, and keep track of who manages what.</p>
        </div>
        <div>
          <button className="btn" type="button" onClick={openCreateModal}>
            <Icon name="plus" /> Create Admin
          </button>
        </div>
      </section>

      {/* ── STATS ── */}
      <section className="admins-stats-grid">
        {stats.map((s) => (
          <div className="stat-card" key={s.key}>
            <div className="stat-card-top">
              <div className="icon-label">
                <span className="stat-icon" style={{ background: s.backgroundColor, color: s.color }}>
                  {s.icon}
                </span>
                <span className="stat-label">{s.label}</span>
              </div>
            </div>
            <strong className="stat-value">{s.value}</strong>
            <span className="stat-sub">{s.sub}</span>
          </div>
        ))}
      </section>

      {error && <p style={{ color: "var(--danger)", marginBottom: 12 }}>{error}</p>}

      {/* ── ADMIN LIST ── */}
      <article className="panel">
        <div className="section-title with-action">
          <div>
            <h2><span className="title-icon"><PiListChecksBold style={SECTION_ICON_SIZE} /></span>Admin List</h2>
            <p className="muted">Manage and monitor all admin accounts.</p>
          </div>
          <div className="toolbar">
            <div className="search-box">
              <i><IoSearch /></i>
              <input
                type="text"
                placeholder="Search admins..."
                value={search}
                onInput={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="select-inline" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="newest">Newest First</option>
              <option value="name">Name A-Z</option>
            </select>
          </div>
        </div>

        <DataTable
          onRowClick={(admin) => openEditModal(admin)}
          columns={[
            {
              key: "name",
              header: "Admin",
              render: (admin) => (
                <div className="admin-row">
                  <span className="avatar">{initials(admin.name)}</span>
                  <span className="row-title">{admin.name}</span>
                  {admin.email === state.session?.email && (
                    <span className="badge approved">You</span>
                  )}
                </div>
              ),
            },
            { key: "email", header: "Email", render: (admin) => admin.email },
            { key: "accessLevel", header: "Access Level", render: (admin) => <AccessLevelBadge accessLevel={admin.accessLevel} /> },
            // { key: "role", header: "Role", render: (admin) => <span className="badge admin">{admin.role}</span> },
            {
              key: "status",
              header: "Status",
              // Every row here is a real login account, there is no pending/invite state in the backend yet
              render: () => <span className="badge approved">Active</span>,
            },
            {
              key: "clients",
              header: "Assigned Clients",
              render: (admin) => {
                const owned = clients.filter((c) => c.adminId === admin.id || c.adminIds?.includes(admin.id));
                if (!owned.length) return <span className="muted">—</span>;
                return <span>{owned.map((c) => c.name).join(", ")}</span>;
              },
            },
            {
              key: "projects",
              header: "Assigned Projects",
              render: (admin) => {
                const assigned = (state.projects || []).filter(
                  (p) => p.adminId === admin.id || p.adminIds?.includes(admin.id)
                );
                if (!assigned.length) return <span className="muted">—</span>;
                return <span>{assigned.map((p) => p.name).join(", ")}</span>;
              },
            },
            // { key: "joined", header: "Joined", render: (admin) => formatDate(admin.createdAt) },
            {
              key: "options",
              header: "Actions",
              render: (admin) => (
                <RowActionsMenu
                  onEdit={() => openEditModal(admin)}
                  onDelete={() => handleDelete(admin.id)}
                />
              ),
            },
          ]}
          data={visibleAdmins}
          // Phones (≤600px) open in card view; List view stays one tap away.
          defaultView={typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches ? "grid" : "list"}
          itemLabel="admins"
          pageSize={5}
          emptyMessage={search ? "No matching admins found." : "No admins found."}
        />
      </article>

      {/* ── RECENT ACTIVITY + WORKSPACE OVERVIEW ── */}
      <section className="admins-bottom-grid">
        <article className="panel">
          <h2><span className="title-icon"><MdOutlineHistory style={SECTION_ICON_SIZE} /></span>Recent Activity</h2>
          <p className="muted panel-subtitle">Latest admins and clients added to the workspace.</p>
          {recentActivity.length ? (
            recentActivity.map((item) => (
              <div key={item.id} className="activity-item activity-row">
                <span className={`activity-bullet activity-bullet-${item.type}`} aria-hidden="true" />
                <div className="activity-content">
                  <span className="activity-text">
                    <strong>{item.name}</strong>{" "}
                    <span className="activity-action">{item.action}</span>
                  </span>
                  <small className="muted">{timeAgo(item.createdAt)}</small>
                </div>
              </div>
            ))
          ) : (
            <div className="empty">No activity yet.</div>
          )}
        </article>

        <article className="panel">
          <h2><span className="title-icon"><MdOutlinePieChart style={SECTION_ICON_SIZE} /></span>Workspace Overview</h2>
          <p className="muted panel-subtitle">Clients, admins, and super admins in this workspace.</p>
          <div className="donut-row">
            <div
              className="donut-chart"
              style={{
                background: `conic-gradient(#7658dd 0% ${clientsPct}%, #0191aa ${clientsPct}% ${clientsPct + adminsPct}%, #fda705 ${clientsPct + adminsPct}% 100%)`,
              }}
            >
              <div className="donut-chart-center">
                <strong>{actualTotal}</strong>
                <span>Total</span>
              </div>
            </div>
            <ul className="donut-legend">
              <li>
                <span className="donut-legend-dot" style={{ background: "#7658dd" }} />
                Clients <strong>{overview.clients}</strong>
              </li>
              <li>
                <span className="donut-legend-dot" style={{ background: "#0191aa" }} />
                Admin <strong>{overview.admins}</strong>
              </li>
              <li>
                <span className="donut-legend-dot" style={{ background: "#fba403" }} />
                Super Admin <strong>{overview.superAdmins}</strong>
              </li>
            </ul>
          </div>
        </article>
      </section>

      {modalOpen && (
        <AdminModal
          admin={modalAdmin}
          clients={clients}
          onClose={closeModal}
          onSaved={handleModalSaved}
        />
      )}
    </div>
  );
}
