import { useState } from "react";

// A Prototype is now just its "shell": which Client it belongs to, its name,
// and a description. Type/status/content live on Versions instead, added
// afterward from the prototype's "View Version" page.
export default function PrototypeModalFields({
  clients = [],
  initialClientId = "",
  initialName = "",
  initialDescription = "",
  isEdit = false,
  showAdminAssign = false,
  admins = [],
}) {
  const [clientId, setClientId] = useState(initialClientId ? String(initialClientId) : "");
  const isNewClient = clientId === "__new__";

  // new client logo preview
  const [newClientLogoPreview, setNewClientLogoPreview] = useState("");
  const handleNewClientLogoChange = (e) => {
    const file = e.target.files?.[0];
    setNewClientLogoPreview(file ? URL.createObjectURL(file) : "");
  };

  // new client admin multi-select
  const [newClientAdminIds, setNewClientAdminIds] = useState([]);

  return (
    <div className="form-grid">

      {isEdit ? (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Client</span>
          <div className="readonly-box">
            {clients.find((c) => String(c.id) === String(initialClientId))?.name || "—"}
          </div>
        </label>
      ) : (
        <>
          <label className="field wide" style={{ gridColumn: "1 / -1" }}>
            <span>Client</span>
            <select
              name="clientId"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              required
            >
              <option value="" disabled>— Select a client —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.company ? ` — ${c.company}` : ""}</option>
              ))}
              <option value="__new__">+ Add New Client</option>
            </select>
          </label>

          {isNewClient && (
            <div className="field wide new-project-inline" style={{ gridColumn: "1 / -1" }}>
              <div className="new-project-inline-head">
                <span>New Client Details</span>
              </div>
              <div className="form-grid">
                <label className="field"><span>Name</span><input name="newClientName" required placeholder="Client name" /></label>
                <label className="field"><span>Email</span><input name="newClientEmail" type="email" required placeholder="name@example.com" /></label>
                <label className="field">
                  <span>Password</span>
                  <input name="newClientPassword" type="password" required placeholder="" />
                </label>
                <label className="field"><span>Company</span><input name="newClientCompany" placeholder="Company" /></label>

                <label className="field wide" style={{ gridColumn: "1 / -1" }}>
                  <span>Company Logo <span className="muted" style={{ fontWeight: 400 }}>(shown on every promotion preview for this client — up to 5 MB)</span></span>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    {newClientLogoPreview && (
                      <img
                        src={newClientLogoPreview}
                        alt="Logo preview"
                        style={{ width: 50, height: 50, objectFit: "cover", border: "1px solid #e2e8f0", flexShrink: 0 }}
                      />
                    )}
                    <input name="newClientLogo" type="file" accept="image/*" onChange={handleNewClientLogoChange} />
                  </div>
                </label>

                {showAdminAssign && (
                  <label className="field wide" style={{ gridColumn: "1 / -1" }}>
                    <span>Assign Admin(s)</span>
                    <select
                      name="newClientAdminIds"
                      multiple
                      style={{ minHeight: "80px" }}
                      value={newClientAdminIds}
                      onChange={(e) => setNewClientAdminIds(Array.from(e.target.selectedOptions, (o) => o.value))}
                    >
                      {admins.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} — {a.email}</option>
                      ))}
                    </select>
                    <small className="muted">Hold Ctrl/Cmd to select more than one. A client can now be managed by multiple admins; leave empty to leave it unassigned.</small>
                  </label>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Prototype Name</span>
        <input name="name" required placeholder="e.g. New Onboarding Flow" defaultValue={initialName || ""} />
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Description <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
        <textarea name="description" style={{ width: "100%", minHeight: "80px" }} defaultValue={initialDescription || ""} />
      </label>
    </div>
  );
}
