import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Modal from "../components/Modal";
import ShareCampaignModal from "../components/ShareCampaignModal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { confirmDelete, successAlert } from "../utils/alerts";
import { getCampaignPhase, idFromParam, formatDate, withSlug } from "../utils/helpers";
import { imageUrl } from "../services/api";
import { TodayBadge } from "../components/TodayBadge";

function CampaignStatusBadge({ status }) {
  const { campaignStatusConfig } = useApp();
  const config = campaignStatusConfig[status] || campaignStatusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

// Small wrapper so the SEO hook only runs once we actually have project data
function ProjectHead({ project }) {
  useDocumentHead(
    project.name,
    `${project.name} — ${project.client || "project"} campaigns and promotions on Review Desk. ${project.description || ""}`.trim()
  );
  return null;
}

export default function ProjectDetailPage() {
  const { projectId } = useParams();
  const parsedProjectId = idFromParam(projectId);
  const { state, loadProjects, loadCampaigns, deleteCampaign, isAdminRole } = useApp();
  const { getProject, getProjectCampaigns, getCampaignTodayPromotions } = useSelectors();
  const navigate = useNavigate();
  const [modal, setModal] = useState(null);
  const [shareCampaign, setShareCampaign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [campaignPhase, setCampaignPhase] = useState("upcoming"); // "upcoming" | "past"

  useEffect(() => {
    Promise.all([loadProjects(), loadCampaigns(parsedProjectId)])
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [projectId]);

  const project = getProject(parsedProjectId);
  const allCampaigns = getProjectCampaigns(parsedProjectId);
  const upcomingCampaigns = allCampaigns.filter((c) => getCampaignPhase(c) === "upcoming");
  const pastCampaigns = allCampaigns.filter((c) => getCampaignPhase(c) === "past");
  const campaigns = campaignPhase === "past" ? pastCampaigns : upcomingCampaigns;
  const isAdmin = isAdminRole(state.session?.role);

  const handleDeleteCampaign = async (campaignId) => {
    const campaign = state.campaigns.find((c) => c.id === campaignId);
    if (!campaign) return;
    if (!(await confirmDelete(`Delete campaign "${campaign.name}"? Promotions linked to it will be deleted too.`))) return;
    try {
      await deleteCampaign(campaignId);
      successAlert("Campaign deleted!", `"${campaign.name}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading project…</div>;
  if (!project) return <div className="empty">Project not found.</div>;

  return (
    <>
      <ProjectHead project={project} />
      <section className="page-head">
        <div className="client-detail-header-main">
          {(project.logo || project.companyLogo) && (
            <img
              src={imageUrl(project.logo || project.companyLogo)}
              alt=""
              className="client-detail-avatar-img"
              style={{ width: 44, height: 44 }}
            />
          )}
          <div>
            <h1>{project.name}</h1>
            <p className="muted">{project.client} · {project.description}</p>
          </div>
        </div>
        <div className="toolbar">
          {isAdmin && (
            <>
              <button className="btn secondary"
                onClick={() => navigate("/projects")}>
                <span><FaArrowLeft />
                </span>Projects</button>
              <button className="btn" onClick={() => setModal({ type: "campaign" })}>
                <Icon name="plus" /> Campaign
              </button>
              <button className="btn secondary" onClick={() => setModal({ type: "project", context: { id: project.id } })}>
                <Icon name="edit" /> Edit
              </button>
            </>
          )}

        </div>
      </section>

      <div className="tabs">
        <button className="active" type="button">Campaigns</button>
        <button type="button" onClick={() => navigate("/calendar")}>Calendar</button>
      </div>

      <div className="tabs" style={{ marginTop: 10 }}>
        <button
          type="button"
          className={campaignPhase === "upcoming" ? "active" : ""}
          onClick={() => setCampaignPhase("upcoming")}
        >
          Upcoming Campaigns ({upcomingCampaigns.length})
        </button>
        <button
          type="button"
          className={campaignPhase === "past" ? "active" : ""}
          onClick={() => setCampaignPhase("past")}
        >
          Past Campaigns ({pastCampaigns.length})
        </button>
      </div>

      <DataTable
        onRowClick={(c) => navigate(`/campaigns/${withSlug(c.id, c.name)}`)}
        rowClassName={(c) => (getCampaignTodayPromotions(c.id).length > 0 ? "campaign-row-today" : "")}
        columns={[
          {
            key: "name",
            header: "Campaign Name",
            render: (c) => {
              const todayCount = getCampaignTodayPromotions(c.id).length;
              return (
                <span className="row-title">
                  {c.name}
                  {todayCount > 0 && <TodayBadge count={todayCount} />}
                </span>
              );
            },
          },
          {
            key: "objective",
            header: "Type",
            render: (c) => c.objective
              ? <span className="badge type">{c.objective.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
              : "—",
          },
          { key: "status", header: "Status", render: (c) => <CampaignStatusBadge status={c.status} /> },
          {
            key: "scheduledDate",
            header: "Scheduled Date",
            render: (c) => {
              if (!c.startDate && !c.endDate) return "—";
              if (c.startDate && c.endDate) return `${formatDate(c.startDate)} - ${formatDate(c.endDate)}`;
              return formatDate(c.startDate || c.endDate);
            },
          },
          {
            key: "options",
            header: "Actions",
            render: (c) => (
              <RowActionsMenu
                previewLabel="View"
                onPreview={() => navigate(`/campaigns/${withSlug(c.id, c.name)}`)}
                onEdit={isAdmin ? () => setModal({ type: "campaign", context: { id: c.id } }) : undefined}
                onShare={isAdmin ? () => setShareCampaign(c) : undefined}
                onDelete={isAdmin ? () => handleDeleteCampaign(c.id) : undefined}
              />
            ),
          },
        ]}
        data={campaigns}
        itemLabel="campaigns"
        emptyMessage={
          allCampaigns.length === 0
            ? "No campaigns in this project yet. Promotions now live inside campaigns — create a campaign first, then add promotions to it."
            : `No ${campaignPhase} campaigns.`
        }
      />

      {modal && (
        <Modal
          type={modal.type}
          context={{ ...modal.context, projectId: parsedProjectId }}
          onClose={() => setModal(null)}
        />
      )}

      {shareCampaign && (
        <ShareCampaignModal campaign={shareCampaign} onClose={() => setShareCampaign(null)} />
      )}
    </>
  );
}