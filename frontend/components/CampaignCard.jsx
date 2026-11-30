import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { formatDate, getCampaignPhase, withSlug } from "../utils/helpers";
import { RowActionsMenu } from "./DataTable";

function CampaignStatusBadge({ status }) {
  const { campaignStatusConfig } = useApp();
  const config = campaignStatusConfig[status] || campaignStatusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

function CampaignPhaseBadge({ campaign }) {
  const phase = getCampaignPhase(campaign);
  return phase === "past"
    ? <span className="badge draft">Past</span>
    : <span className="badge approved">Upcoming</span>;
}

export default function CampaignCard({ campaign, onEdit, onDelete }) {
  const { isAdminRole, state } = useApp();
  const navigate = useNavigate();
  const isAdmin = isAdminRole(state.session?.role);

  const handleOpen = () => {
    navigate(`/campaigns/${withSlug(campaign.id, campaign.name)}`);
  };

  return (
    <article className="card" onClick={handleOpen} style={{ cursor: "pointer" }}>
      <div className="card-head">
        <div>
          <h3>{campaign.name}</h3>

          <div className="meta-line">
            <CampaignStatusBadge status={campaign.status} />
            <CampaignPhaseBadge campaign={campaign} />
            {campaign.objective && <span className="badge type">{campaign.objective.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>}
            {(campaign.startDate || campaign.endDate) && (
              <span>{formatDate(campaign.startDate)} – {formatDate(campaign.endDate)}</span>
            )}
            {campaign.budget != null && <span>Budget: ₹{Number(campaign.budget).toLocaleString("en-IN")}</span>}
            <span>{campaign.promotionCount ?? 0} promotion{(campaign.promotionCount ?? 0) === 1 ? "" : "s"}</span>
          </div>

          {campaign.description && <p className="muted">{campaign.description}</p>}

          {(campaign.channels?.length || campaign.tags?.length) ? (
            <div className="meta-line" style={{ marginTop: 6 }}>
              {campaign.channels?.map((ch) => (
                <span key={ch} className="badge type">{ch}</span>
              ))}
              {campaign.tags?.map((tag) => (
                <span key={tag} className="badge draft">#{tag}</span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="toolbar" onClick={(e) => e.stopPropagation()}>
          <button className="btn secondary small" onClick={handleOpen}>View</button>
          {isAdmin && (
            <RowActionsMenu
              onEdit={() => onEdit?.(campaign.id)}
              onDelete={() => onDelete?.(campaign.id)}
            />
          )}
        </div>
      </div>
    </article>
  );
}