import { useEffect, useMemo, useState } from "react";
import { IoSearch } from "react-icons/io5";
import Icon from "./Icon";
import { imageUrl } from "../services/api";
import { useApp } from "../context/AppContext";

// Same square-tile avatar used on the SEO Clients table, kept local so this
// modal has no dependency on SeoClientsPage.
function ClientAvatar({ client }) {
  if (client.logo) {
    return <img src={imageUrl(client.logo)} alt="" className="seo-client-avatar-img" />;
  }
  const initial = (client.name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span className="seo-client-avatar">{initial}</span>;
}

/**
 * "Add Existing Client" — lets an admin pick one or more clients that
 * already exist in the main ReviewDesk Clients database and associate them
 * with the SEO Dashboard. This never creates a new Client row; it only
 * calls linkSeoClients(ids), which asks the server to link the selected
 * ids. The main Clients database is untouched either way.
 */
export default function AddExistingSeoClientModal({ onClose }) {
  const { state, loadClients, linkSeoClients } = useApp();
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadingClients, setLoadingClients] = useState(!state.clients?.length);
  const [error, setError] = useState("");

  // This modal is the one place that needs to see the FULL main Clients
  // list (to pick from) — load it on demand rather than assuming some
  // other page already populated it.
  useEffect(() => {
    if (state.clients?.length) { setLoadingClients(false); return; }
    loadClients().catch((e) => setError(e.message)).finally(() => setLoadingClients(false));
  }, []);

  const alreadyLinkedIds = useMemo(
    () => new Set((state.seoClients || []).map((c) => c.id)),
    [state.seoClients]
  );

  // Clients from the main database that are NOT already in the SEO
  // Dashboard's list — these are the only ones worth picking here.
  const pickable = useMemo(
    () => (state.clients || []).filter((c) => !alreadyLinkedIds.has(c.id)),
    [state.clients, alreadyLinkedIds]
  );

  const visible = useMemo(() => {
    const value = search.toLowerCase().trim();
    if (!value) return pickable;
    return pickable.filter(
      (c) =>
        c.name?.toLowerCase().includes(value) ||
        c.email?.toLowerCase().includes(value) ||
        c.company?.toLowerCase().includes(value)
    );
  }, [pickable, search]);

  const toggle = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async () => {
    if (!selectedIds.length || saving) return;
    setSaving(true);
    setError("");
    try {
      await linkSeoClients(selectedIds);
      onClose();
    } catch (e) {
      setError(e.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal seo-existing-client-modal">
        <div className="modal-head">
          <h2><Icon name="users" /> Add Existing Client</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="seo-existing-client-body">
          <div className="search-box">
            <i><IoSearch /></i>
            <input
              type="text"
              placeholder="Search clients by name, email or company..."
              value={search}
              onInput={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>

          {error && <p style={{ color: "var(--danger)", margin: "10px 0 0" }}>{error}</p>}

          <div className="seo-existing-client-list">
            {loadingClients ? (
              <p className="muted" style={{ padding: "20px 4px" }}>Loading clients…</p>
            ) : visible.length === 0 ? (
              <p className="muted" style={{ padding: "20px 4px" }}>
                {pickable.length === 0
                  ? "All your clients are already added to the SEO Dashboard."
                  : "No matching clients found."}
              </p>
            ) : (
              visible.map((client) => {
                const checked = selectedIds.includes(client.id);
                return (
                  <label key={client.id} className={`seo-existing-client-row ${checked ? "is-checked" : ""}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(client.id)}
                    />
                    <ClientAvatar client={client} />
                    <span className="seo-existing-client-info">
                      <span className="seo-existing-client-name">{client.name}</span>
                      <span className="seo-existing-client-meta">
                        {client.email}
                        {client.company ? ` · ${client.company}` : ""}
                      </span>
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn secondary" type="button" onClick={onClose}>Cancel</button>
          <button
            className="btn"
            type="button"
            onClick={handleSubmit}
            disabled={!selectedIds.length || saving}
          >
            <Icon name="check" />
            {saving ? "Adding…" : `Add Selected Clients${selectedIds.length ? ` (${selectedIds.length})` : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
