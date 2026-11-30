import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { formatDate, assignedClientNames, notificationLabel, withSlug } from "../utils/helpers";
import { StatusBadge, TypeBadge } from "./Badges";
import { RowActionsMenu } from "./DataTable";

export default function PromotionCard({ promo, onEdit, onDelete }) {
  const { state, isAdminRole } = useApp(); 
  const { getVersions, getProject, getCampaign } = useSelectors();
  const navigate = useNavigate();

  const versions = getVersions(promo.id);
  const project = getProject(promo.projectId);
  const campaign = promo.campaignId ? getCampaign(promo.campaignId) : null;

  const unreadNotifs = (state.notifications || []).filter(
    (n) => n.promotionId === promo.id && !n.isRead
  );

  const handleOpen = () => {
    navigate(`/promotions/${withSlug(promo.id, promo.title)}`);
  };

  const isAdmin = isAdminRole(state.session?.role); 

  return (
   <article className="pr-div" onClick={handleOpen} style={{ cursor: "pointer" }}>
     <div className="card-head p-card-head">
    <div className="p-card-left">
      <h3 className="p-card-title">{promo.title}</h3>
        <strong>Campaign Name : </strong>{campaign && <span className="badge type" title="Linked campaign"> {campaign.name}</span>}
      <div className="meta-line p-card-meta">
        <TypeBadge type={promo.type} />
        <StatusBadge status={promo.status} />
       
        {unreadNotifs.length > 0 && (
          <span className="badge new-update" title={unreadNotifs.map(n => n.title).join(" • ")}>
            {notificationLabel(unreadNotifs[0].type)}
            {unreadNotifs.length > 1 ? ` (+${unreadNotifs.length - 1})` : ""}
          </span>
        )}

        <span className="p-card-date-text">
          {formatDate(promo.scheduledDate)}
        </span>

        <span className="versions-length p-card-versions">
          {versions.length > 0 ? `${versions.length} options` : "No creative"}
        </span>

        <span className="clientusers p-card-clients">
          {assignedClientNames(project?.clientUsers || [], state.clients)}
        </span>
      </div>

      <p className="muted p-card-desc">{promo.description}</p>
    </div>

    <div className="toolbar p-card-toolbar" onClick={(e) => e.stopPropagation()}>
      {/* Preview for admin + super_admin */}
      <button className="btn secondary small p-btn p-btn-preview" onClick={handleOpen}>
        {isAdmin ? "Preview" : "Review"}
      </button>

      {/* Edit/Delete for admin + super_admin, tucked behind a single ⋮ menu */}
      {isAdmin && (
        <RowActionsMenu
          onEdit={() => onEdit?.(promo.id)}
          onDelete={() => onDelete?.(promo.id)}
        />
      )}
    </div>
  </div>
</article>
  );
}