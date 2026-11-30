import { useState } from "react";
import { imageUrl } from "../../services/api";

export default function ClientModalFields({ isEdit = false, showAdminAssign = false, admins = [], initialAdminIds = [], currentLogoUrl = "", seoType = false }) {
  // Captured once here and reused everywhere this client's promotions are
  // previewed (Promotion Preview + Social Preview) — no need to re-upload
  // or re-type the company name/logo per project or per promotion.
  const [preview, setPreview] = useState(currentLogoUrl ? imageUrl(currentLogoUrl) : "");

  // Controlled selection — initialized once from the client being edited,
  // same pattern as ProjectModalFields' client/admin multi-selects.
  const [selectedAdminIds, setSelectedAdminIds] = useState(initialAdminIds.map(String));

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) { setPreview(currentLogoUrl ? imageUrl(currentLogoUrl) : ""); return; }
    setPreview(URL.createObjectURL(file));
  };

  return (
    <div className="form-grid">
      <label className="field"><span>Name</span><input name="name" required placeholder="Client name" /></label>
      <label className="field"><span>Email</span><input name="email" type="email" required placeholder="name@example.com" /></label>
      <label className="field">
        <span>Password</span>
        <input name="password" type="password" required={!isEdit} placeholder={isEdit ? "Leave blank to keep current" : ""} />
      </label>
      <label className="field"><span>Company</span><input name="company" placeholder="Company" /></label>

      {seoType && !isEdit && (
        <div className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Type</span>
          <span className="badge client-type-seo" style={{ width: "fit-content" }}>SEO</span>
          <small className="muted">This client is being added from the SEO Dashboard, so its type is set to SEO automatically.</small>
        </div>
      )}

      <label className="field wide">
        <span>Company Logo <span className="muted" style={{ fontWeight: 400 }}>(shown on every promotion preview for this client — up to 5 MB)</span></span>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {preview && (
            <img
              src={preview}
              alt="Logo preview"
              style={{ width: 50, height: 50, objectFit: "cover", border: "1px solid #e2e8f0", flexShrink: 0 }}
            />
          )}
          <input name="logo" type="file" accept="image/*" onChange={handleLogoChange} />
        </div>
        {isEdit && <small className="muted">Leave blank to keep the current logo.</small>}
      </label>

      {showAdminAssign && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Assign Admin(s)</span>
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
          <small className="muted">Hold Ctrl/Cmd to select more than one. A client can now be managed by multiple admins; leave empty to leave it unassigned.</small>
        </label>
      )}
    </div>
  );
}
