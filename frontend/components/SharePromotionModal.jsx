import { useState, useEffect } from "react";
import Icon from "./Icon";
import { promotionsAPI } from "../services/api";
import { withSlug } from "../utils/helpers";
import { successAlert } from "../utils/alerts";

// Copies text to the clipboard and flashes "Copied!" on the trigger button.
function CopyButton({ text, disabled }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for browsers/contexts without clipboard API access
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button type="button" className="btn secondary" onClick={handleCopy} disabled={disabled || !text}>
      {copied ? <><Icon name="check" /> Copied</> : <><Icon name="link" /> Copy</>}
    </button>
  );
}

/**
 * Lets an admin/super_admin share a SINGLE promotion two ways — same model
 * as ShareCampaignModal, just scoped to one promotion instead of the whole
 * campaign:
 *  - Public link  — no login needed, strictly view-only (this one
 *    promotion's creative + captions, nothing else in the campaign).
 *  - Login-required link — the normal in-app URL. Whoever opens it must
 *    sign in; once signed in, their existing role permissions apply.
 */
export default function SharePromotionModal({ promotion, onClose }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [shareEnabled, setShareEnabled] = useState(false);
  const [shareToken, setShareToken] = useState(null);
  const [feedbackEnabled, setFeedbackEnabled] = useState(true);
  const [feedbackSaving, setFeedbackSaving] = useState(false);

  const origin = window.location.origin;
  // App is mounted under the /review-desk basename (see App.jsx BrowserRouter)
  const basePath = `${origin}/review-desk`;

  const publicUrl = shareToken ? `${basePath}/share/promotion/${shareToken}` : "";
  const loginUrl = `${basePath}/promotions/${withSlug(promotion.id, promotion.title)}`;

  useEffect(() => {
    let alive = true;
    promotionsAPI.getShareStatus(promotion.id)
      .then((res) => {
        if (!alive) return;
        setShareEnabled(res.shareEnabled);
        setShareToken(res.shareToken);
        setFeedbackEnabled(res.feedbackEnabled !== false);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [promotion.id]);

  const applyStatus = (res) => {
    setShareEnabled(res.shareEnabled);
    setShareToken(res.shareToken);
    setFeedbackEnabled(res.feedbackEnabled !== false);
  };

  const handleFeedbackToggle = async (nextEnabled) => {
    setFeedbackSaving(true);
    setError("");
    try {
      const res = await promotionsAPI.setFeedbackEnabled(promotion.id, nextEnabled);
      applyStatus(res);
      successAlert(
        nextEnabled ? "Feedback enabled" : "Feedback disabled",
        nextEnabled
          ? "Clients viewing the public link will see the Feedback box again."
          : "The Feedback box is now hidden from the public link."
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleToggle = async (nextEnabled) => {
    setSaving(true);
    setError("");
    try {
      // Turning on for the very first time (no token yet) — generate one.
      const res = nextEnabled && !shareToken
        ? await promotionsAPI.generateShareLink(promotion.id)
        : await promotionsAPI.setShareEnabled(promotion.id, nextEnabled);
      applyStatus(res);
      successAlert(
        nextEnabled ? "Public link enabled" : "Public link disabled",
        nextEnabled ? "Anyone with the link can now view this promotion." : "The public link no longer works."
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await promotionsAPI.generateShareLink(promotion.id);
      applyStatus(res);
      successAlert("Link regenerated", "The old public link no longer works.");
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await promotionsAPI.revokeShareLink(promotion.id);
      applyStatus(res);
      successAlert("Public link revoked", "The link has been permanently disabled.");
    } catch (e) {
      setError(e.message);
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
      <div className="modal" style={{ width: "55%", maxWidth: "55%" }}>
        <div className="modal-head">
          <h2><Icon name="share" /> Share "{promotion.title}"</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div style={{ padding: "4px 24px 8px" }}>
          {loading ? (
            <p className="muted">Loading share settings…</p>
          ) : (
            <>
              {error && <p style={{ color: "var(--danger)", marginBottom: 12 }}>{error}</p>}

              {/* Public, view-only link */}
              <div style={{ marginBottom: 22, marginTop: 22, paddingBottom: 20, borderBottom: "1px solid var(--border, #e5e7eb)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                  <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: 15 }}>
                    <Icon name="globe" /> Public link (view-only)
                  </h3>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: saving ? "not-allowed" : "pointer" }}>
                    <input style={{ width: "16px", height: "16px" }}
                      type="checkbox"
                      checked={shareEnabled}
                      disabled={saving}
                      onChange={(e) => handleToggle(e.target.checked)}
                    />
                    <span className="muted" style={{ fontSize: 16 }}>{shareEnabled ? "On" : "Off"}</span>
                  </label>
                </div>
                <p className="muted" style={{ fontSize: 13, margin: "0 20px 12px", lineHeight: "1.6" }}>
                  Anyone with this link can view just this promotion — no login required, and the rest of the campaign stays private.
                </p>

                {shareEnabled && shareToken ? (
                  <>
                    <div style={{ display: "flex", gap: 8, marginLeft: "20px" }}>
                      <input type="text" readOnly value={publicUrl} onFocus={(e) => e.target.select()}
                        style={{ flex: 1, padding: "8px 10px", borderRadius: 6, color: "rgb(93 90 90)", border: "1px solid var(--border, #e5e7eb)", fontSize: 13 }} />
                      <CopyButton text={publicUrl} disabled={saving} />
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 10, marginLeft: "20px" }}>
                      <button type="button" className="btn secondary" onClick={handleRegenerate} disabled={saving}>
                        Regenerate link
                      </button>
                      <button type="button" className="btn danger" onClick={handleRevoke} disabled={saving}>
                        Revoke
                      </button>
                    </div>
                  </>
                ) : (
                  <button type="button" className="btn" onClick={() => handleToggle(true)} disabled={saving}>
                    <Icon name="link" /> Create public link
                  </button>
                )}

                {/* Feedback box shown to clients on this promotion's public link */}
                <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px dashed var(--border, #e5e7eb)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: 15 }}>
                      <Icon name="message" /> Feedback option for client
                    </h3>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: feedbackSaving ? "not-allowed" : "pointer" }}>
                      <input style={{ width: "16px", height: "16px" }}
                        type="checkbox"
                        checked={feedbackEnabled}
                        disabled={feedbackSaving}
                        onChange={(e) => handleFeedbackToggle(e.target.checked)}
                      />
                      <span className="muted" style={{ fontSize: 16 }}>{feedbackEnabled ? "On" : "Off"}</span>
                    </label>
                  </div>
                  <p className="muted" style={{ fontSize: 13, margin: "0 20px 0", lineHeight: "1.6" }}>
                    {feedbackEnabled
                      ? "The Feedback box shows on this promotion's public link."
                      : "The Feedback box is hidden from this promotion's public link."}
                  </p>
                </div>
              </div>

              {/* Login-required, full-access link */}
              <div>
                <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px", fontSize: 15 }}>
                  <Icon name="lock" /> Login-required link (full access)
                </h3>
                <p className="muted" style={{ fontSize: 13, margin: "0 20px 12px" }}>
                  Opens this promotion inside Review Desk. The person must sign in first.
                </p>
                <div style={{ display: "flex", gap: 8, marginLeft: "20px" }}>
                  <input type="text" readOnly value={loginUrl} onFocus={(e) => e.target.select()}
                    style={{ flex: 1, padding: "10px 10px", borderRadius: 6, border: "1px solid var(--border, #e5e7eb)", fontSize: 14, color: "rgb(93 90 90)" }} />
                  <CopyButton text={loginUrl} />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn secondary" type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}