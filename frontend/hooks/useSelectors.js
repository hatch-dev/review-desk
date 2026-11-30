import { useApp } from "../context/AppContext";
import { getPromotionPhase } from "../utils/helpers";

const ADMIN_ROLES = ["admin", "super_admin"];

export function useSelectors() {
  const { state } = useApp();

  function isAdminRole() {
    return ADMIN_ROLES.includes(state.session?.role);
  }

  function getVisibleProjects() {
    if (!state.session) return [];
    if (isAdminRole()) return state.projects;
    return state.projects.filter((p) => p.clientUsers.includes(state.session.email));
  }

  function getProject(id = state.selectedProjectId) {
    const normalizedId = id != null ? Number(id) : null;
    // Unmatched project IDs resolve to null, preventing incorrect project associations.
    return state.projects.find((p) => p.id === normalizedId) || null;
  }

  function getProjectPromotions(projectId = state.selectedProjectId) {
    const normalizedProjectId = projectId != null ? Number(projectId) : null;
    const visibleIds = new Set(getVisibleProjects().map((p) => p.id));

    return state.promotions
      .filter((promo) => {
        if (state.session?.role === "client" && promo.status === "Draft") return false;
        if (normalizedProjectId && promo.projectId !== normalizedProjectId) return false;
        if (!visibleIds.has(promo.projectId)) return false;
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }
function getProjectCampaigns(projectId = state.selectedProjectId) {
    const normalizedProjectId = projectId != null ? Number(projectId) : null;
    const visibleIds = new Set(getVisibleProjects().map((p) => p.id));

    return (state.campaigns || [])
      .filter((c) => {
        if (normalizedProjectId && c.projectId !== normalizedProjectId) return false;
        if (!visibleIds.has(c.projectId)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

function getProjectPrototypes(projectId = state.selectedProjectId) {
    const normalizedProjectId = projectId != null ? Number(projectId) : null;
    const visibleIds = new Set(getVisibleProjects().map((p) => p.id));

    return (state.prototypes || [])
      .filter((p) => {
        if (!p.projectId) return false; // legacy-only view: prototypes attached to a project
        if (normalizedProjectId && p.projectId !== normalizedProjectId) return false;
        if (!visibleIds.has(p.projectId)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  // Prototypes belong to Clients with shared access control.
  function getVisibleClients() {
    if (!state.session) return [];
    if (isAdminRole()) return state.clients || [];
    return (state.clients || []).filter((c) => c.email === state.session.email);
  }

  function getClient(id) {
    const normalizedId = id != null ? Number(id) : null;
    return (state.clients || []).find((c) => c.id === normalizedId);
  }

  function getClientPrototypes(clientId = null) {
    const normalizedClientId = clientId != null ? Number(clientId) : null;
    const visibleIds = new Set(getVisibleClients().map((c) => c.id));
    const email = state.session?.email;

    return (state.prototypes || [])
      .filter((p) => {
        const ownerId = p.clientId;
        const sharedIds = p.sharedClientIds || [];
        if (normalizedClientId) {
          return ownerId === normalizedClientId || sharedIds.includes(normalizedClientId);
        }
        if (isAdminRole()) return true;
        return visibleIds.has(ownerId) || sharedIds.some((id) => visibleIds.has(id))
          || (email && (p.clientName === email)); // defensive fallback, normally unused
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  function getPrototype(id) {
    const normalizedId = id != null ? Number(id) : null;
    return (state.prototypes || []).find((p) => p.id === normalizedId);
  }

  function getCampaign(id) {
    const normalizedId = id != null ? Number(id) : null;
    return (state.campaigns || []).find((c) => c.id === normalizedId);
  }

  function getCampaignPromotions(campaignId) {
    const normalizedId = campaignId != null ? Number(campaignId) : null;
    return state.promotions.filter((p) => p.campaignId === normalizedId);
  }

  // Highlights campaigns with promotions scheduled today.
  function getCampaignTodayPromotions(campaignId) {
    return getCampaignPromotions(campaignId).filter((p) => getPromotionPhase(p) === "today" && p.status !== "Published"); // no blink once published
  }

  // Highlights projects with promotions scheduled today..
  function getProjectTodayPromotions(projectId) {
    return getProjectPromotions(projectId).filter((p) => getPromotionPhase(p) === "today" && p.status !== "Published"); // no blink once published
  }



  function getCalendarPromotions() {
    return state.calendarProjectFilter === "all"
      ? getProjectPromotions(null)
      : getProjectPromotions(state.calendarProjectFilter);
  }

  function getCalendarCampaigns() {
    return state.calendarProjectFilter === "all"
      ? getProjectCampaigns(null)
      : getProjectCampaigns(state.calendarProjectFilter);
  }

  function getPromotion(id = state.selectedPromotionId) {
    const normalizedId = id != null ? Number(id) : null;
    return getProjectPromotions(null).find((p) => p.id === normalizedId);
  }

  function getVersions(promotionId) {
    return state.versions
      .filter((v) => v.promotionId === promotionId)
      .sort((a, b) => b.version - a.version);
  }

  function getComments(promotionId) {
    return state.comments
      .filter((c) => c.promotionId === promotionId)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }

  return {
    getVisibleProjects, getProject, getProjectPromotions, getCalendarPromotions, getCalendarCampaigns, getPromotion, getVersions, getComments, isAdminRole,
    getProjectCampaigns, getCampaign, getCampaignPromotions, getCampaignTodayPromotions, getProjectTodayPromotions,
    getProjectPrototypes, getPrototype,
    getVisibleClients, getClient, getClientPrototypes,
  };
}