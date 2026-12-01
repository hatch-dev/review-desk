import { useState, useRef, useEffect } from "react";
import { statusConfig } from "../../context/AppContext";
import { assignedClientNames, looksLikeHtml } from "../../utils/helpers";
import SlideFileUploadFields from "./SlideFileUploadFields";
import { linkedinAPI } from "../../api/linkedinApi";

// Strips HTML tags for a plain-text preview (used by the "Text" tab so raw
// markup like <p style="..."> typed in the HTML tab never shows up as text).
function stripHtml(html) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

// checks by name match with string coercion so number ids like 4 and string "4" both work
function checkIsEmailType(typeId, promotionTypes) {
  const type = promotionTypes?.find((item) => String(item.id) === String(typeId));
  return String(typeId) === "email" || type?.name?.toLowerCase().includes("email") || false;
}

// ─── Reusable HTML/Text Editor ────────────────────────────────────────────────
function HtmlEditor({ name, label, placeholder, initialValue = "", minHeight = "100px" }) {
  const [mode, setMode] = useState(() => (looksLikeHtml(initialValue) ? "html" : "text"));
  const [value, setValue] = useState(initialValue);
  // Switching HTML -> Text converts the markup to plain text once (as on live).
  const switchToText = () => {
    if (mode === "text") return;
    setValue(stripHtml(value));
    setMode("text");
  };

  return (
    <div style={{ gridColumn: "1 / -1", marginBottom: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontWeight: 500, fontSize: 14 }}>{label}</span>
        <div style={{ display: "flex", border: "1px solid #d1d5db", borderRadius: 6, overflow: "hidden" }}>
          <button
            type="button"
            onClick={switchToText}
            style={{
              padding: "3px 12px", fontSize: 12, cursor: "pointer", border: "none",
              background: mode === "text" ? "#2d6cdf" : "#f9fafb",
              color: mode === "text" ? "#fff" : "#374151",
              fontWeight: mode === "text" ? 600 : 400,
            }}
          >
            Text
          </button>
          <button
            type="button"
            onClick={() => setMode("html")}
            style={{
              padding: "3px 12px", fontSize: 12, cursor: "pointer", border: "none",
              background: mode === "html" ? "#2d6cdf" : "#f9fafb",
              color: mode === "html" ? "#fff" : "#374151",
              fontWeight: mode === "html" ? 600 : 400,
              borderLeft: "1px solid #d1d5db",
            }}
          >
            {"</>"} HTML
          </button>
        </div>
      </div>

      {/* hidden input so form serialization picks up value */}
      <input type="hidden" name={name} value={value} />

      {mode === "text" ? (
        <textarea
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={{ width: "100%", minHeight, resize: "vertical", fontFamily: "inherit", boxSizing: "border-box", whiteSpace: "pre-wrap" }}
        />
      ) : (
        <div style={{ border: "1px solid #d1d5db", borderRadius: 6, overflow: "hidden" }}>
          <div style={{ background: "#1e1e2e", padding: "4px 10px", fontSize: 11, color: "#a6adc8", fontFamily: "monospace" }}>
            HTML Editor — output will render as HTML
          </div>
          <textarea
            placeholder={`<p>${placeholder}</p>`}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            style={{
              width: "100%", minHeight, resize: "vertical",
              fontFamily: "'Fira Code', 'Courier New', monospace",
              fontSize: 13, background: "#1e1e2e", color: "#cdd6f4",
              border: "none", padding: "10px", outline: "none",
              lineHeight: 1.6, boxSizing: "border-box",
            }}
          />
          {value.trim() && (
            <div style={{ borderTop: "1px solid #313244", padding: "10px 12px", background: "#fff", fontSize: 13 }}>
              <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 4 }}>Preview:</div>
              <div dangerouslySetInnerHTML={{ __html: value }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Caption Editor (social — uses array name "captions") ────────────────────
function CaptionEditor({ index, label, placeholder, initialValue = "" }) {
  const [mode, setMode] = useState("text");
  const [value, setValue] = useState(initialValue);

  return (
    <div style={{ gridColumn: "1 / -1", marginBottom: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontWeight: 500, fontSize: 14 }}>{label}</span>
        <div style={{ display: "flex", border: "1px solid #d1d5db", borderRadius: 6, overflow: "hidden" }}>
          <button type="button" onClick={() => setMode("text")}
            style={{
              padding: "3px 12px", fontSize: 12, cursor: "pointer", border: "none",
              background: mode === "text" ? "#2d6cdf" : "#f9fafb",
              color: mode === "text" ? "#fff" : "#374151",
              fontWeight: mode === "text" ? 600 : 400,
            }}
          >Text</button>
          <button type="button" onClick={() => setMode("html")}
            style={{
              padding: "3px 12px", fontSize: 12, cursor: "pointer", border: "none",
              background: mode === "html" ? "#2d6cdf" : "#f9fafb",
              color: mode === "html" ? "#fff" : "#374151",
              fontWeight: mode === "html" ? 600 : 400,
              borderLeft: "1px solid #d1d5db",
            }}
          >{"</>"} HTML</button>
        </div>
      </div>

      <input type="hidden" name="captions" value={value} />

      {mode === "text" ? (
        <textarea
          placeholder={placeholder}
          value={stripHtml(value)}
          onChange={(e) => setValue(e.target.value)}
          style={{ width: "100%", minHeight: index === 0 ? "80px" : "60px", resize: "vertical", fontFamily: "inherit", boxSizing: "border-box" }}
        />
      ) : (
        <div style={{ border: "1px solid #d1d5db", borderRadius: 6, overflow: "hidden" }}>
          <div style={{ background: "#1e1e2e", padding: "4px 10px", fontSize: 11, color: "#a6adc8", fontFamily: "monospace" }}>
            HTML Editor — output will render as HTML
          </div>
          <textarea
            placeholder={`<p>${placeholder}</p>`}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            style={{
              width: "100%", minHeight: index === 0 ? "100px" : "70px", resize: "vertical",
              fontFamily: "'Fira Code', 'Courier New', monospace", fontSize: 13,
              background: "#1e1e2e", color: "#cdd6f4", border: "none",
              padding: "10px", outline: "none", lineHeight: 1.6, boxSizing: "border-box",
            }}
          />
          {value.trim() && (
            <div style={{ borderTop: "1px solid #313244", padding: "10px 12px", background: "#fff", fontSize: 13 }}>
              <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 4 }}>Preview:</div>
              <div dangerouslySetInnerHTML={{ __html: value }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── LinkedIn Page Select ─────────────────────────────────────────────────────
// Optional dropdown letting the promotion target one of the client's
// connected LinkedIn Company Pages. Saves the page's organizationUrn onto
// the promotion (field: linkedInPageUrn).
function LinkedInPageSelect({ clientId, initialValue = "" }) {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!clientId) {
      setAccounts([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    linkedinAPI
      .listAccounts(clientId)
      .then((data) => { if (!cancelled) setAccounts(data || []); })
      .catch((err) => { if (!cancelled) setError(err.message || "Failed to load LinkedIn pages"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [clientId]);

  const pages = accounts.flatMap((a) => a.pages || []);

  return (
    <label className="field">
      <span>Post to LinkedIn Page</span>
      <select name="linkedInPageUrn" defaultValue={initialValue || ""} disabled={loading || !clientId || pages.length === 0}>
        <option value="">— Don't post to LinkedIn —</option>
        {pages.map((page) => (
          <option key={page.id} value={page.organizationUrn}>{page.pageName}</option>
        ))}
      </select>
      {!loading && clientId && pages.length === 0 && !error && (
        <small className="muted" style={{ display: "block", marginTop: 4 }}>
          Not connected — connect first (see this client's LinkedIn tab).
        </small>
      )}
      {error && (
        <small className="muted" style={{ display: "block", marginTop: 4, color: "var(--danger)" }}>
          {error}
        </small>
      )}
    </label>
  );
}

// ─── Main Toggle ──────────────────────────────────────────────────────────────
// Field order, labels and e-mail-only fields match the live build.
function PromotionTypeToggle({
  typeId,
  setTypeId,
  emailType,
  promotionTypes,
  initialSubjectLine,
  initialContactList,
  initialMainContent,
  initialPreviewText,
  initialSenderName,
  initialSenderEmail,
  initialScheduledTime,
}) {
  return (
    <>
      {/* Title / Campaign Name */}
      <label className="field">
        <span>{emailType ? "Campaign Name" : "Title"}</span>
        <input name="title" required />
      </label>

      {/* Type */}
      <label className="field">
        <span>Type</span>
        <select name="type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          {promotionTypes.map((t) => (
            <option key={t.id} value={String(t.id)}>{t.name}</option>
          ))}
        </select>
      </label>

      {/* Scheduled Date */}
      <label className="field">
        <span>{emailType ? "Schedule Date" : "Scheduled Date"}</span>
        <input name="scheduledDate" type="date" required />
      </label>

      {emailType && (
        <label className="field">
          <span>Schedule Time</span>
          <input name="scheduledTime" type="time" defaultValue={initialScheduledTime || ""} />
        </label>
      )}

      {/* Status */}
      <label className="field">
        <span>Status</span>
        <select name="status">
          {Object.keys(statusConfig).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      {/* E-mail-only fields */}
      {emailType && (
        <>
          <label className="field">
            <span>Email Subject</span>
            <input
              name="subjectLine"
              required
              defaultValue={initialSubjectLine || ""}
              placeholder="Subject shown in the recipient's inbox"
            />
          </label>
          <label className="field">
            <span>Recipient / Contact List</span>
            <input name="contactList" placeholder="Newsletter subscribers, CRM list..." defaultValue={initialContactList || ""} />
          </label>
          <label className="field">
            <span>Sender Name</span>
            <input name="senderName" placeholder="e.g. Hatch2Web Team" defaultValue={initialSenderName || ""} />
          </label>
          <label className="field">
            <span>Sender Email</span>
            <input name="senderEmail" type="email" placeholder="no-reply@yourcompany.com" defaultValue={initialSenderEmail || ""} />
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>Preview Text</span>
            <input
              name="previewText"
              maxLength={200}
              placeholder="Short summary shown next to the subject in the inbox"
              defaultValue={initialPreviewText || ""}
            />
          </label>
        </>
      )}

      {/* Description — always visible */}
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Description</span>
        <textarea name="description" style={{ width: "100%", minHeight: "80px" }} />
        <small className="muted" style={{ display: "block", marginTop: 4 }}>
          Use **text** for <strong>bold</strong>. Line breaks are kept as-is.
        </small>
      </label>

      {emailType && (
        <HtmlEditor
          name="mainContent"
          label="Email Body"
          placeholder="Write the main email content..."
          initialValue={initialMainContent || ""}
          minHeight="160px"
        />
      )}
    </>
  );
}

// ─── Default Export ───────────────────────────────────────────────────────────
export default function PromotionModalFields({
  promoType,
  project,
  clients,
  promotionTypes,
  campaigns = [],
  initialCampaignId = "",
  initialCaptions,
  initialSubjectLine,  
  initialContactList,  
  initialMainContent,  
  initialPreviewText,
  initialSenderName,
  initialSenderEmail,
  initialScheduledTime,
  initialLinkedInPageUrn = "",
}) {
  const clientId = project?.clientId || project?.clientIds?.[0] || null;

  // Default to first NON-email (social) type on load
  const getDefaultType = () => {
    if (promoType) return String(promoType);
    const firstSocial = promotionTypes.find((t) => !checkIsEmailType(String(t.id), promotionTypes));
    return firstSocial?.id !== undefined
      ? String(firstSocial.id)
      : promotionTypes[0]?.id !== undefined
      ? String(promotionTypes[0].id)
      : "";
  };
  const [typeId, setTypeId] = useState(getDefaultType);
  const emailType = checkIsEmailType(typeId, promotionTypes);

  return (
    <div className="form-grid">
      <PromotionTypeToggle
        typeId={typeId}
        setTypeId={setTypeId}
        emailType={emailType}
        promotionTypes={promotionTypes}
        initialSubjectLine={initialSubjectLine}
        initialContactList={initialContactList}
        initialMainContent={initialMainContent}
        initialPreviewText={initialPreviewText}
        initialSenderName={initialSenderName}
        initialSenderEmail={initialSenderEmail}
        initialScheduledTime={initialScheduledTime}
      />

      <label className="field">
        <span>Campaign</span>
        <select name="campaignId" defaultValue={initialCampaignId ?? ""}>
          <option value="">— No campaign —</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>

      {/* hidden for now
      <LinkedInPageSelect clientId={clientId} initialValue={initialLinkedInPageUrn} />
      */}

      <div className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Assigned Client Users</span>
        <div className="readonly-box">
          {assignedClientNames(project?.clientUsers || [], clients)}
        </div>
      </div>
      <div className="wide" style={{ gridColumn: "1 / -1" }}>
        {emailType ? (
          <SlideFileUploadFields key="email-creative" required={false} isSocial={false} hideCaptions fieldLabel="Email Creative" />
        ) : (
          <SlideFileUploadFields key="social-creative" required={false} isSocial={false} />
        )}
      </div>
      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Publishing Notes</span>
        <textarea
          name="notes"
          placeholder={
            emailType
              ? "Internal notes about this email creative (optional) — only saved if you attach a creative above."
              : "Where should this be posted? e.g. Facebook & Instagram only, skip LinkedIn — only applies if you attach a file above. Leave blank if you're not uploading a creative yet."
          }
        />
      </label>
    </div>
  );
}