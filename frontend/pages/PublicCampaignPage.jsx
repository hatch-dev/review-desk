import { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { publicAPI } from "../services/api";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import brandLogo from "../assets/review-desk-whitebg.svg";
import { formatDate } from "../utils/helpers";
import { SplitDescription } from "../components/RichCaption";

function CampaignStatusBadge({ status }) {
  const { campaignStatusConfig } = useApp();
  const config = campaignStatusConfig[status] || campaignStatusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

function PromoStatusBadge({ status }) {
  const { statusConfig } = useApp();
  const config = statusConfig[status] || statusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

// Public, unauthenticated wrapper: no sidebar/topbar, just a light header
// with the Review Desk mark and a "view-only" notice.
function PublicShell({ children }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg, #f5f6fa)" }}>
      <header style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "16px 24px", background: "#fff", borderBottom: "1px solid var(--border, #e5e7eb)",
      }}>
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          <img src={brandLogo} alt="ReviewDesk" style={{ height: 28 }} />
        </Link>
        <span className="badge type" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="globe" /> Public view-only link
        </span>
      </header>
      <main className="public-campaign-page" style={{  }}>{children}</main>
    </div>
  );
}

export default function PublicCampaignPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [campaign, setCampaign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    publicAPI.getCampaign(token)
      .then((data) => alive && setCampaign(data))
      .catch((e) => alive && setError(e.message || "This share link is invalid or has been disabled."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [token]);

  useDocumentHead(
    campaign ? campaign.name : "Shared campaign",
    campaign ? `${campaign.name} — shared promotions on Review Desk.` : "A campaign shared via Review Desk."
  );

  return (
    <PublicShell>
      {loading && <div className="empty">Loading shared campaign…</div>}

      {!loading && error && (
        <div className="empty">
          <p>{error}</p>
        </div>
      )}

      {!loading && campaign && (
        <>
          <section className="page-head">
            <div>
              <h1>{campaign.name}</h1>
              <p className="muted">
                {campaign.projectName || campaign.clientName || "—"}
                {campaign.objective ? ` · ${campaign.objective}` : ""}
              </p>
              {campaign.description && (
                <div className="muted" style={{ marginTop: 6 }}>
                  <SplitDescription text={campaign.description} />
                </div>
              )}
            </div>
            <CampaignStatusBadge status={campaign.status} />
          </section>

          <div className="panel data-table-wrap" style={{ marginTop: 16 }}>
            <div className="data-table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Promotion Title</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Scheduled Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campaign.promotions.length === 0 && (
                    <tr><td colSpan={5} className="muted" style={{ padding: 20 }}>No promotions in this campaign yet.</td></tr>
                  )}
                  {campaign.promotions.map((promo) => (
                    <tr key={promo.id}>
                      <td className="row-title">{promo.title}</td>
                      <td>{promo.type ? <span className="badge type">{promo.type}</span> : "—"}</td>
                      <td><PromoStatusBadge status={promo.status} /></td>
                      <td>{formatDate(promo.scheduledDate)}</td>
                      <td>
                        <button
                          type="button"
                          className="link-action"
                          onClick={() => navigate(`/share/campaign/${token}/promotions/${promo.id}`)}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </PublicShell>
  );
}