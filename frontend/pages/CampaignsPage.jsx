import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import ShareCampaignModal from "../components/ShareCampaignModal";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { IoSearch } from "react-icons/io5";
import { confirmDelete, successAlert } from "../utils/alerts";
import { getCampaignPhase, formatDate, withSlug } from "../utils/helpers";
import { TodayBadge } from "../components/TodayBadge";

function CampaignStatusBadge({ status }) {
  const { campaignStatusConfig } = useApp();
  const config = campaignStatusConfig[status] || campaignStatusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

export default function CampaignsPage() {
  const { state, loadProjects, loadCampaigns, deleteCampaign, isAdminRole } = useApp();
  const { getProjectCampaigns, getCampaignPromotions, getCampaignTodayPromotions } = useSelectors();
  const navigate = useNavigate();

  const [modal, setModal] = useState(null);
  const [shareCampaign, setShareCampaign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [campaignPhase, setCampaignPhase] = useState("upcoming"); // "upcoming" | "past"

  useEffect(() => {
    Promise.all([loadProjects(), loadCampaigns()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const allCampaigns = getProjectCampaigns(null); // null = no project filter -> every campaign this user can see

  const searched = allCampaigns.filter((c) => {
    const value = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(value) ||
      c.description?.toLowerCase().includes(value) ||
      c.objective?.toLowerCase().includes(value)
    );
  });

  const upcomingCampaigns = searched.filter((c) => getCampaignPhase(c) === "upcoming");
  const pastCampaigns = searched.filter((c) => getCampaignPhase(c) === "past");
  const campaigns = campaignPhase === "past" ? pastCampaigns : upcomingCampaigns;
  const isAdmin = isAdminRole(state.session?.role);

  const handleDelete = async (campaignId) => {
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

  if (loading) return <div className="empty">Loading campaigns…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Campaigns</h1>
          <p className="muted">All campaigns across your projects.</p>
        </div>
      </section>

      <div className="search-box">
        <i><IoSearch /></i>
        <input
          type="text"
          placeholder="Search..."
          value={search}
          onInput={(e) => setSearch(e.target.value)}
        />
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
        rowClassName={(c) => (getCampaignTodayPromotions(c.id).length > 0 ? "campaign-row-today" : "")}
        onRowClick={(c) => navigate(`/campaigns/${withSlug(c.id, c.name)}`)}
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
            key: "project",
            header: "Project",
            render: (c) => state.projects.find((p) => p.id === c.projectId)?.name || "—",
          },
          {
            key: "objective",
            header: "Objective",
            render: (c) => c.objective
              ? <span className="badge type">{c.objective.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
              : "—",
          },
          { key: "status", header: "Status", render: (c) => <CampaignStatusBadge status={c.status} /> },
          {
            key: "promotions",
            header: "Promotions",
            render: (c) => <span className="muted">{getCampaignPromotions(c.id)?.length || 0}</span>,
          },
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
                onDelete={isAdmin ? () => handleDelete(c.id) : undefined}
              />
            ),
          },
        ]}
        data={campaigns}
        itemLabel="campaigns"
        emptyMessage={searched.length === 0 ? "No campaigns yet." : `No ${campaignPhase} campaigns.`}
      />

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => setModal(null)}
        />
      )}

      {shareCampaign && (
        <ShareCampaignModal campaign={shareCampaign} onClose={() => setShareCampaign(null)} />
      )}
    </>
  );
}