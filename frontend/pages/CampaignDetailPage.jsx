import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Modal from "../components/Modal";
import ShareCampaignModal from "../components/ShareCampaignModal";
import SharePromotionModal from "../components/SharePromotionModal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { StatusBadge, TypeBadge } from "../components/Badges";
import { SplitDescription } from "../components/RichCaption";
import { TodayBadge } from "../components/TodayBadge";
import { formatDate, assignedClientNames, idFromParam, withSlug, getPromotionPhase } from "../utils/helpers";
import { FaArrowLeft } from "react-icons/fa6";
import { confirmDelete, successAlert } from "../utils/alerts";

function CampaignStatusBadge({ status }) {
  const { campaignStatusConfig } = useApp();
  const config = campaignStatusConfig[status] || campaignStatusConfig.Draft;
  return (
    <span className={`badge ${config.className}`} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
      {config.label}
    </span>
  );
}

// Shows "N Assigned Users" — click to reveal the actual names instead of avatar initials
function AssignedUsersChip({ clientUsers = [], clients = [] }) {
  const [expanded, setExpanded] = useState(false);

  if (!clientUsers.length) {
    return (
      <span className="meta-line-item" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <Icon name="users" /> No assigned users
      </span>
    );
  }

  return (
    <span
      onClick={() => setExpanded((v) => !v)}
      title={expanded ? "Click to collapse" : "Click to view names"}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: expanded ? "var(--accent)" : "inherit" }}
    >
      <Icon name="users" />
      {expanded
        ? assignedClientNames(clientUsers, clients)
        : `${clientUsers.length} Assigned User${clientUsers.length === 1 ? "" : "s"}`}
    </span>
  );
}

// Small wrapper so the SEO hook only runs once we actually have campaign data
function CampaignHead({ campaign, project }) {
  useDocumentHead(
    campaign.name,
    `${campaign.name} campaign${project?.name ? ` for ${project.name}` : ""} — promotions, creatives, and approval status on Review Desk.`
  );
  return null;
}

// Drag-and-drop reorder for the promotions table (admin only).
function ReorderablePromotionsTable({ promotions, navigate, onEdit, onShare, onDelete, onReorder, emptyMessage = "No promotions linked to this campaign yet." }) {
  const [order, setOrder] = useState(promotions);
  const [dragId, setDragId] = useState(null);

  // Re-sync whenever the underlying list changes (add/delete/fresh load)
  useEffect(() => {
    if (dragId == null) setOrder(promotions);
  }, [promotions]);

  const handleDragOver = (overId) => (e) => {
    e.preventDefault();
    if (overId === dragId) return;
    setOrder((prev) => {
      const dragIdx = prev.findIndex((p) => p.id === dragId);
      const overIdx = prev.findIndex((p) => p.id === overId);
      if (dragIdx === -1 || overIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(overIdx, 0, moved);
      return next;
    });
  };

  const handleDragEnd = () => {
    setDragId(null);
    const changed = order.some((p, i) => p.id !== promotions[i]?.id);
    if (changed) onReorder(order.map((p) => p.id));
  };

  if (!order.length) {
    return (
      <div className="panel data-table-wrap">
        <div className="empty" style={{ padding: 20 }}>{emptyMessage}</div>
      </div>
    );
  }

  return (
    <div className="panel data-table-wrap">
      <div className="data-table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 36 }}></th>
              <th>Promotion Title</th>
              <th>Type</th>
              <th>Status</th>
              <th>Scheduled Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {order.map((promo) => (
              <tr
                key={promo.id}
                draggable
                onDragStart={() => setDragId(promo.id)}
                onDragOver={handleDragOver(promo.id)}
                onDrop={(e) => e.preventDefault()}
                onDragEnd={handleDragEnd}
                onClick={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                style={{ opacity: dragId === promo.id ? 0.5 : 1, cursor: "pointer" }}
              >
                <td
                  title="Drag to reorder"
                  onClick={(e) => e.stopPropagation()}
                  style={{ cursor: "grab", color: "var(--muted, #9aa1ac)", textAlign: "center" }}
                >
                  <Icon name="drag" />
                </td>
                <td className="row-title">{promo.title}</td>
                <td><TypeBadge type={promo.type} /></td>
                <td><StatusBadge status={promo.status} /></td>
                <td>{formatDate(promo.scheduledDate)}</td>
                <td>
                  <RowActionsMenu
                    previewLabel="Preview"
                    onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                    onEdit={() => onEdit(promo.id)}
                    onShare={() => onShare(promo)}
                    onDelete={() => onDelete(promo.id)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Plain (non-draggable) admin table shared by the Past and Today tabs — same
// row actions as the reorderable table, minus the drag handle/reorder since
// re-ordering isn't meaningful for either group (already happened, or all
// sharing "today" as their date). `highlightToday` turns on the same
// glow/twinkle row treatment used elsewhere for today's promotions.
function StaticPromotionsTable({ promotions, navigate, onEdit, onShare, onDelete, emptyMessage, highlightToday = false }) {
  if (!promotions.length) {
    return (
      <div className="panel data-table-wrap">
        <div className="empty" style={{ padding: 20 }}>{emptyMessage}</div>
      </div>
    );
  }

  return (
    <div className="panel data-table-wrap">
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
            {promotions.map((promo) => {
              const showToday = highlightToday && promo.status !== "Published"; // no blink once published
              return (
              <tr
                key={promo.id}
                onClick={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                className={showToday ? "promo-row-today" : undefined}
                style={{ cursor: "pointer" }}
              >
                <td className="row-title">{promo.title}</td>
                <td><TypeBadge type={promo.type} /></td>
                <td><StatusBadge status={promo.status} /></td>
                <td>
                  {formatDate(promo.scheduledDate)}
                  {showToday && <TodayBadge />}
                </td>
                <td>
                  <RowActionsMenu
                    previewLabel="Preview"
                    onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                    onEdit={() => onEdit(promo.id)}
                    onShare={() => onShare(promo)}
                    onDelete={() => onDelete(promo.id)}
                  />
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CampaignDetailPage() {
  const { campaignId } = useParams();
  const parsedCampaignId = idFromParam(campaignId);
  const navigate = useNavigate();

  const {
    state, loadProjects, loadCampaigns, loadPromotions, loadClients, loadTypes,
    deletePromotion, reorderCampaignPromotions, isAdminRole,
  } = useApp();
  const { getCampaign, getProject, getCampaignPromotions } = useSelectors();

  const [modal, setModal] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  // Which promotion's SharePromotionModal is open (null = closed). Holds the
  // whole promotion object so the modal has title/id without a re-lookup.
  const [sharePromo, setSharePromo] = useState(null);
  const [loading, setLoading] = useState(true);
  // "today" | "upcoming" | "past" — null until the user picks one, so the
  // default can favor "Today" when the campaign actually has promotions
  // scheduled today (computed below, once promotions have loaded).
  const [promotionTab, setPromotionTab] = useState(null);

  // Load projects + all campaigns + clients (needed to resolve assigned user names)
  useEffect(() => {
    Promise.all([
      loadProjects(),
      loadCampaigns(),
      loadClients(),
      state.promotionTypes?.length ? null : loadTypes(),
    ])
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [campaignId]);

  const campaign = getCampaign(parsedCampaignId);
  const project = campaign ? getProject(campaign.projectId) : null;

  // Once we know which project this campaign belongs to, load that project's promotions
  useEffect(() => {
    if (campaign?.projectId) {
      loadPromotions(campaign.projectId).catch(console.error);
    }
  }, [campaign?.projectId]);

  // Every promotion in this campaign is bucketed by its date, dynamically,
  // against the real current date (never hardcoded): scheduled exactly
  // today, scheduled after today ("upcoming"), or scheduled before today
  // ("past") — each gets its own tab, with today's getting the highlighted,
  // twinkling "Today" treatment.
  const allPromotions = getCampaignPromotions(parsedCampaignId);
  const todayPromotions = allPromotions.filter((p) => getPromotionPhase(p) === "today");
  const upcomingPromotions = allPromotions.filter((p) => getPromotionPhase(p) === "upcoming");
  const pastPromotions = allPromotions.filter((p) => getPromotionPhase(p) === "past");
  // The Upcoming tab used to say "No promotions linked" even when the campaign
  // had promotions on the Today/Past tabs (while the header said "2 promotions linked").
  const upcomingEmptyMessage = allPromotions.length
    ? "No upcoming promotions — check the Today or Past tab."
    : "No promotions linked to this campaign yet.";
  // Default to the "Today" tab when there's anything to show there, else "Upcoming".
  const activePromotionTab = promotionTab || (todayPromotions.length > 0 ? "today" : "upcoming");
  const isAdmin = isAdminRole(state.session?.role);

  const handleDeletePromotion = async (promotionId) => {
    const promo = state.promotions.find((p) => p.id === promotionId);
    if (!promo) return;
    if (!(await confirmDelete(`Delete promotion "${promo.title}"?`))) return;
    try {
      await deletePromotion(promotionId);
      successAlert("Promotion deleted!", `"${promo.title}" has been removed.`);
    } catch (e) {
      alert(e.message);
    }
  };

  const handleReorderPromotions = async (promotionIds) => {
    // Dragging only reorders the strictly-upcoming subset shown on screen,
    // but the server expects the full set of ids linked to the campaign —
    // so today's + past promotions are appended after, keeping their
    // existing relative order.
    const fullOrder = [...promotionIds, ...todayPromotions.map((p) => p.id), ...pastPromotions.map((p) => p.id)];
    try {
      await reorderCampaignPromotions(campaign.id, fullOrder);
    } catch (e) {
      alert(e.message);
      // Resync with the server's actual order after a failed save.
      loadPromotions(campaign.projectId).catch(console.error);
    }
  };

  if (loading) return <div className="empty">Loading campaign…</div>;
  if (!campaign) return <div className="empty">Campaign not found.</div>;

  return (
    <>
      <CampaignHead campaign={campaign} project={project} />
      <button
        className="btn secondary"
        style={{ marginBottom: 14 }}
        onClick={() => navigate(`/projects/${withSlug(campaign.projectId, project?.name)}`)}
      >
        <span><FaArrowLeft /></span> Back to {project?.name || "Project"}
      </button>

      <section className="panel campaign-hero">
        <div className="page-head" style={{ marginBottom: 0 }}>
          <div>
            <h1><strong>Campaign Name :</strong> {campaign.name}</h1>
            <p className="muted">
              <strong>Project:</strong> {project?.name || "—"}
              {campaign.objective ? ` · ${campaign.objective.replace(/([a-z])([A-Z])/g, "$1 $2")}` : ""}
            </p>
            <p className="muted">
              <strong>Scheduled Date:</strong>{" "}
              {campaign.startDate || campaign.endDate
                ? campaign.startDate && campaign.endDate
                  ? `${formatDate(campaign.startDate)} - ${formatDate(campaign.endDate)}`
                  : formatDate(campaign.startDate || campaign.endDate)
                : "—"}
            </p>
            {campaign.description && (
              <div className="muted" style={{ marginTop: 8 }}>
                <SplitDescription text={campaign.description} />
              </div>
            )}
          </div>
          {isAdmin && (
            <div className="toolbar">
              <button className="btn secondary" onClick={() => setShareOpen(true)}>
                <Icon name="share" /> Share
              </button>
            </div>
          )}
        </div>
      </section>

      <div className="titleWithButton" style={{ margin: "15px 0px", display: "flex", justifyContent: "space-between", width: "100%"}}>
        <div className="section-title">
        <h2>Promotions in this campaign</h2>
        <p className="muted">
          {allPromotions.length} promotion{allPromotions.length === 1 ? "" : "s"} linked to "{campaign.name}".
        </p>
      </div>
      {isAdmin && (
        <div className="toolbar" style={{ margin: "16px 15px", justifyContent: "flex-end" }}>
          <button
            className="btn"
            onClick={() => setModal({ type: "promotion", context: { projectId: campaign.projectId, campaignId: campaign.id } })}
          >
            <Icon name="plus" /> Add Promotion
          </button>
        </div>
      )}
      </div>

      <div className="tabs" style={{ marginTop: 10 }}>
        <button
          type="button"
          className={activePromotionTab === "today" ? "active" : ""}
          onClick={() => setPromotionTab("today")}
        >
          ☀ Today ({todayPromotions.length})
        </button>
        <button
          type="button"
          className={activePromotionTab === "upcoming" ? "active" : ""}
          onClick={() => setPromotionTab("upcoming")}
        >
          Upcoming ({upcomingPromotions.length})
        </button>
        <button
          type="button"
          className={activePromotionTab === "past" ? "active" : ""}
          onClick={() => setPromotionTab("past")}
        >
          Past ({pastPromotions.length})
        </button>
      </div>

      {activePromotionTab === "past" ? (
        isAdmin ? (
          <StaticPromotionsTable
            promotions={pastPromotions}
            navigate={navigate}
            onEdit={(id) => setModal({ type: "promotion", context: { id } })}
            onShare={(promo) => setSharePromo(promo)}
            onDelete={handleDeletePromotion}
            emptyMessage="No past promotions yet."
          />
        ) : (
          <DataTable
            onRowClick={(promo) => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
            columns={[
              {
                key: "title",
                header: "Promotion Title",
                render: (promo) => <span className="row-title">{promo.title}</span>,
              },
              { key: "type", header: "Type", render: (promo) => <TypeBadge type={promo.type} /> },
              { key: "status", header: "Status", render: (promo) => <StatusBadge status={promo.status} /> },
              { key: "scheduledDate", header: "Scheduled Date", render: (promo) => formatDate(promo.scheduledDate) },
              {
                key: "options",
                header: "Actions",
                render: (promo) => (
                  <RowActionsMenu
                    previewLabel="Review"
                    onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                  />
                ),
              },
            ]}
            data={pastPromotions}
            itemLabel="promotions"
            emptyMessage="No past promotions yet."
          />
        )
      ) : activePromotionTab === "today" ? (
        isAdmin ? (
          <StaticPromotionsTable
            promotions={todayPromotions}
            navigate={navigate}
            onEdit={(id) => setModal({ type: "promotion", context: { id } })}
            onShare={(promo) => setSharePromo(promo)}
            onDelete={handleDeletePromotion}
            emptyMessage="Nothing scheduled for today."
            highlightToday
          />
        ) : (
          <DataTable
            onRowClick={(promo) => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
            rowClassName={(promo) => (promo.status !== "Published" ? "promo-row-today" : "")}
            columns={[
              {
                key: "title",
                header: "Promotion Title",
                render: (promo) => <span className="row-title">{promo.title}</span>,
              },
              { key: "type", header: "Type", render: (promo) => <TypeBadge type={promo.type} /> },
              { key: "status", header: "Status", render: (promo) => <StatusBadge status={promo.status} /> },
              {
                key: "scheduledDate",
                header: "Scheduled Date",
                render: (promo) => (
                  <>
                    {formatDate(promo.scheduledDate)}
                    {promo.status !== "Published" && <TodayBadge />}
                  </>
                ),
              },
              {
                key: "options",
                header: "Actions",
                render: (promo) => (
                  <RowActionsMenu
                    previewLabel="Review"
                    onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                  />
                ),
              },
            ]}
            data={todayPromotions}
            itemLabel="promotions"
            emptyMessage="Nothing scheduled for today."
          />
        )
      ) : isAdmin ? (
        <ReorderablePromotionsTable
          promotions={upcomingPromotions}
          navigate={navigate}
          onEdit={(id) => setModal({ type: "promotion", context: { id } })}
          onShare={(promo) => setSharePromo(promo)}
          onDelete={handleDeletePromotion}
          onReorder={handleReorderPromotions}
          emptyMessage={upcomingEmptyMessage}
        />
      ) : (
        <DataTable
          onRowClick={(promo) => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
          columns={[
            {
              key: "title",
              header: "Promotion Title",
              render: (promo) => <span className="row-title">{promo.title}</span>,
            },
            { key: "type", header: "Type", render: (promo) => <TypeBadge type={promo.type} /> },
            { key: "status", header: "Status", render: (promo) => <StatusBadge status={promo.status} /> },
            { key: "scheduledDate", header: "Scheduled Date", render: (promo) => formatDate(promo.scheduledDate) },
            {
              key: "options",
              header: "Actions",
              render: (promo) => (
                <RowActionsMenu
                  previewLabel="Review"
                  onPreview={() => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)}
                />
              ),
            },
          ]}
          data={upcomingPromotions}
          itemLabel="promotions"
          emptyMessage={upcomingEmptyMessage}
        />
      )}

      {modal && (
        <Modal
          type={modal.type}
          context={{ ...modal.context, projectId: campaign.projectId }}
          onClose={() => setModal(null)}
        />
      )}

      {shareOpen && (
        <ShareCampaignModal campaign={campaign} onClose={() => setShareOpen(false)} />
      )}

      {sharePromo && (
        <SharePromotionModal promotion={sharePromo} onClose={() => setSharePromo(null)} />
      )}
    </>
  );
}