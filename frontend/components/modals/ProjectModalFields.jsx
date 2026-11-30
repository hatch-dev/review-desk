import { useState } from "react";
import { imageUrl } from "../../services/api";

export default function ProjectModalFields({
  state = {},
  admins = null,
  initialClientIds = [],
  initialAdminIds = [],
  currentLogoUrl = "",
  currentCompanyLogoUrl = "",
}) {
  const clients = state.clients || [];

  // Controlled selections — initialized once from the project being edited
  // (already available synchronously from state.projects), so pre-selection
  // doesn't depend on timing/ordering with the async clients/admins fetch
  // used purely to populate the list of *options*.
  const [selectedClientIds, setSelectedClientIds] = useState(initialClientIds.map(String));
  const [selectedAdminIds, setSelectedAdminIds] = useState(initialAdminIds.map(String));

  // This project's OWN logo (separate from the client's logo). Falls back to
  // the client's logo in the preview when this project doesn't have its own.
  const [preview, setPreview] = useState(
    currentLogoUrl ? imageUrl(currentLogoUrl) : (currentCompanyLogoUrl ? imageUrl(currentCompanyLogoUrl) : "")
  );
  const [removeLogo, setRemoveLogo] = useState(false);

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    setRemoveLogo(false);
    if (!file) {
      setPreview(currentLogoUrl ? imageUrl(currentLogoUrl) : (currentCompanyLogoUrl ? imageUrl(currentCompanyLogoUrl) : ""));
      return;
    }
    setPreview(URL.createObjectURL(file));
  };

  const handleRemoveLogoToggle = (e) => {
    const checked = e.target.checked;
    setRemoveLogo(checked);
    setPreview(checked
      ? (currentCompanyLogoUrl ? imageUrl(currentCompanyLogoUrl) : "")
      : (currentLogoUrl ? imageUrl(currentLogoUrl) : ""));
  };

  return (
    <div className="form-grid" style={{ }}>
      <label className="field">
        <span>Project Name</span>
        <input name="name" required placeholder="e.g. Spring Campaign" />
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Assigned Client(s)</span>
        <select
          name="clientIds"
          multiple
          required
          style={{ minHeight: "80px" }}
          value={selectedClientIds}
          onChange={(e) => setSelectedClientIds(Array.from(e.target.selectedOptions, (o) => o.value))}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.company ? ` — ${c.company}` : ""}</option>
          ))}
        </select>
        {clients.length === 0 ? (
          <small className="muted">No clients yet — add one first from the Clients page.</small>
        ) : (
          <small className="muted">Hold Ctrl/Cmd to select more than one. These clients will be able to view this project.</small>
        )}
      </label>

      {/* Admin assignment is only editable by a super_admin — a regular
          admin is always assigned to their own projects automatically. */}
      {admins && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Assigned Admin(s)</span>
          <select
            name="adminIds"
            multiple
            style={{ minHeight: "80px" }}
            value={selectedAdminIds}
            onChange={(e) => setSelectedAdminIds(Array.from(e.target.selectedOptions, (o) => o.value))}
          >
            {admins.map((a) => (
              <option key={a.id} value={a.id}>{a.name} — {a.email}</option>
            ))}
          </select>
          <small className="muted">Hold Ctrl/Cmd to select more than one. Leave empty to default to the selected client's own admin.</small>
        </label>
      )}

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>
          Project Logo{" "}
          <span className="muted" style={{ fontWeight: 400 }}>
            (optional — overrides the client's logo for this project only, up to 5 MB)
          </span>
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {preview && (
            <img
              src={preview}
              alt="Logo preview"
              style={{ width: 50, height: 50, objectFit: "cover", border: "1px solid #e2e8f0", flexShrink: 0, borderRadius: 6 }}
            />
          )}
          <input name="logo" type="file" accept="image/*" onChange={handleLogoChange} disabled={removeLogo} />
        </div>

        {currentLogoUrl && (
          <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontWeight: 400 }}>
            <input
              type="checkbox"
              name="removeLogo"
              value="true"
              checked={removeLogo}
              onChange={handleRemoveLogoToggle}
            />
            <span className="muted">Remove this project's custom logo — use the client's logo instead</span>
          </label>
        )}
        {!currentLogoUrl && (
          <small className="muted">
            {currentCompanyLogoUrl
              ? "This project currently shows the client's logo. Upload a file above to give it its own."
              : "Upload a logo here if this project needs a different one than the client's default."}
          </small>
        )}
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Description</span>
        <input name="description" placeholder="Brief description..." />
      </label>
    </div>
  );
}
