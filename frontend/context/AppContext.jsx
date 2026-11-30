import { createContext, useContext, useState, useEffect, useCallback } from "react";
import {
  authAPI, projectsAPI, promotionsAPI, versionsAPI, campaignsAPI, prototypesAPI,
  commentsAPI, clientsAPI, typesAPI, notificationsAPI, seoProjectsAPI,
  seoClientsAPI, seoKeywordsAPI, seoBacklinksAPI, saveToken, clearToken,
} from "../services/api";
import { connectSocket, disconnectSocket } from "../socket";


export const statusConfig = {
  Draft: { className: "draft", label: "Draft" },
  "Pending Approval": { className: "pending", label: "Pending Approval" },
  Approved: { className: "approved", label: "Approved" },
  "Revision Required": { className: "revision", label: "Revision Required" },
  Published: { className: "published", label: "Published" },
};

// Campaigns use their own status set (separate from the promotion statuses above)
export const campaignStatusConfig = {
  Draft: { className: "draft", label: "Draft" },
  Active: { className: "approved", label: "Active" },
  Paused: { className: "pending", label: "Paused" },
  Completed: { className: "published", label: "Completed" },
  Archived: { className: "revision", label: "Archived" },
};

export const seoProjectStatusConfig = {
  Active: { className: "seo-status-active", label: "Active" },
  OnHold: { className: "seo-status-hold", label: "On Hold" },
  Completed: { className: "seo-status-completed", label: "Completed" },
};

export const campaignObjectiveOptions = [
  { value: "BrandAwareness", label: "Brand Awareness" },
  { value: "LeadGen", label: "Lead Gen" },
  { value: "Engagement", label: "Engagement" },
  { value: "Conversions", label: "Conversions" },
  { value: "Retention", label: "Retention" },
  { value: "Other", label: "Other" },
];

// Prototypes use their own status set (separate from promotions/campaigns above)
export const prototypeStatusConfig = {
  Draft: { className: "draft", label: "Draft" },
  InReview: { className: "pending", label: "In Review" },
  Approved: { className: "approved", label: "Approved" },
  Archived: { className: "revision", label: "Archived" },
};

// PrototypeType enum values, paired with a friendly label for display.
export const prototypeTypeOptions = [
  { value: "HTML", label: "HTML" },
  { value: "URL", label: "URL / Live Link" },
  { value: "IMAGE", label: "Image" },
  { value: "PDF", label: "PDF" },
];

// "projects" | "prototype" | "hybrid" | "none" 
export const clientTypeConfig = {
  projects: { className: "client-type-projects", label: "Projects" },
  prototype: { className: "client-type-prototype", label: "Prototype" },
  hybrid: { className: "client-type-hybrid", label: "Hybrid (Projects + Prototype)" },
  none: { className: "client-type-none", label: "Unassigned" },
};


export const adminAccessLevelOptions = [
  { value: "ContentManager", label: "Content Manager", className: "content-manager" },
  { value: "Editor", label: "Editor", className: "editor" },
  { value: "SEOManager", label: "SEO Manager", className: "seo-manager" },
  { value: "MarketingManager", label: "Marketing Manager", className: "marketing-manager" },
  { value: "Developer", label: "Developer", className: "developer" },
  { value: "Designer", label: "Designer", className: "designer" },
];

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [projects, setProjects] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [prototypes, setPrototypes] = useState([]);
  const [versions, setVersions] = useState([]);
  const [comments, setComments] = useState([]);
  const [clients, setClients] = useState([]);
  const [seoProjects, setSeoProjects] = useState([]);
  const [seoKeywords, setSeoKeywords] = useState([]);
  const [seoBacklinks, setSeoBacklinks] = useState([]);
  const [seoClients, setSeoClients] = useState([]);
  const [promotionTypes, setPromotionTypes] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [selectedPromotionId, setSelectedPromotionId] = useState(null);
  const [calendarProjectFilter, setCalendarProjectFilter] = useState("all");

  // Dedup flags — prevent concurrent duplicate fetches
  const _loading = {};

  useEffect(() => {
    const token = localStorage.getItem("pd_token");
    if (!token) { setSessionLoading(false); return; }
    authAPI.me()
      .then(({ session }) => setSession(session))
      .catch(() => clearToken())
      .finally(() => setSessionLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const { token, session } = await authAPI.login(email, password);
    saveToken(token);
    setSession(session);
    return session;
  }, []);

  const toggleNotifications = useCallback(async (enabled) => {
    const prevSession = session;
    setSession(prev => prev ? { ...prev, notificationsEnabled: enabled } : prev);
    try {
      const res = await authAPI.setNotificationsEnabled(enabled);
      setSession(prev => prev ? { ...prev, notificationsEnabled: res.notificationsEnabled } : prev);
      return res.notificationsEnabled;
    } catch (e) {
      setSession(prevSession); // revert on failure
      throw e;
    }
  }, [session]);

  const logout = useCallback(() => {
    clearToken();
    setSession(null);
    setProjects([]); setPromotions([]); setCampaigns([]); setPrototypes([]); setVersions([]);
    setComments([]); setClients([]); setSeoProjects([]); setPromotionTypes([]);
   setSeoKeywords([]); setSeoBacklinks([]);
    setNotifications([]);
    setSelectedProjectId(null); setSelectedPromotionId(null);
  }, []);

  const loadProjects = useCallback(async () => {
    if (_loading.projects) return;
    _loading.projects = true;
    try {
      const data = await projectsAPI.list();
      setProjects(data);
      return data;
    } finally { _loading.projects = false; }
  }, []);

  const loadSeoProjects = useCallback(async () => {
    if (_loading.seoProjects) return;
    _loading.seoProjects = true;
    try {
      const data = await seoProjectsAPI.list();
      setSeoProjects(data);
      return data;
    } finally { _loading.seoProjects = false; }
  }, []);

  // ONLY the clients explicitly added to the SEO Dashboard 
  const loadSeoClients = useCallback(async () => {
    if (_loading.seoClients) return;
    _loading.seoClients = true;
    try {
      const data = await seoClientsAPI.list();
      setSeoClients(data);
      return data;
    } finally { _loading.seoClients = false; }
  }, []);


  const linkSeoClients = useCallback(async (clientIds) => {
    const data = await seoClientsAPI.link(clientIds);
    setSeoClients(data);
    return data;
  }, []);


  const loadSeoProjectsForClient = useCallback(async (clientId) => {
    const data = await seoProjectsAPI.listForClient(clientId);
    setSeoProjects((prev) => [...prev.filter((p) => p.clientId !== clientId), ...data]);
    return data;
  }, []);


  const getSeoProjectForClient = useCallback(async (clientId, projectId) => {
    const project = await seoProjectsAPI.getForClient(clientId, projectId);
    setSeoProjects((prev) => [...prev.filter((p) => p.id !== project.id), project]);
    return project;
  }, []);


  const createSeoProject = useCallback(async (data) => {
    const project = await seoProjectsAPI.create(data);
    setSeoProjects(prev => [project, ...prev]);
    return project;
  }, []);

  const updateSeoProject = useCallback(async (id, data) => {
    const project = await seoProjectsAPI.update(id, data);
    setSeoProjects(prev => prev.map(p => (p.id === id ? project : p)));
    return project;
  }, []);

  const deleteSeoProject = useCallback(async (id) => {
    await seoProjectsAPI.remove(id);
    setSeoProjects(prev => prev.filter(p => p.id !== id));
    setSeoKeywords(prev => prev.filter(k => k.seoProjectId !== id));
    setSeoBacklinks(prev => prev.filter(b => b.seoProjectId !== id));
  }, []);

 
  const loadSeoKeywords = useCallback((seoProjectId, period) => {
    const key = "seoKeywords_" + (seoProjectId || "all") + "_" + (period || "all");
    if (_loading[key]) return _loading[key];
    const promise = (async () => {
      try {
        const data = await seoKeywordsAPI.list(seoProjectId, period);
        if (!period) {
          setSeoKeywords(prev => {
            if (seoProjectId) {
              return [...prev.filter(k => k.seoProjectId !== Number(seoProjectId)), ...data];
            }
            return data;
          });
        }
        return data;
      } finally { delete _loading[key]; }
    })();
    _loading[key] = promise;
    return promise;
  }, []);

  // See loadSeoKeywords above — same period-vs-shared-cache rule applies.
  const loadSeoBacklinks = useCallback(async (seoProjectId, period) => {
    const key = "seoBacklinks_" + (seoProjectId || "all") + "_" + (period || "all");
    if (_loading[key]) return [];
    _loading[key] = true;
    try {
      const data = await seoBacklinksAPI.list(seoProjectId, period);
      if (!period) {
        setSeoBacklinks(prev => {
          if (seoProjectId) {
            return [...prev.filter(b => b.seoProjectId !== Number(seoProjectId)), ...data];
          }
          return data;
        });
      }
      return data;
    } finally { _loading[key] = false; }
  }, []);


  const searchSeoKeyword = useCallback(async (seoProjectId, keyword) => {
    const row = await seoKeywordsAPI.search({ seoProjectId, keyword });
    setSeoKeywords(prev => [row, ...prev]);
    return row;
  }, []);

  const deleteSeoKeyword = useCallback(async (id) => {
    await seoKeywordsAPI.remove(id);
    setSeoKeywords(prev => prev.filter(k => k.id !== id));
  }, []);

  const loadPromotions = useCallback(async (projectId) => {
    const key = "promotions_" + (projectId || "all");
    if (_loading[key]) return [];
    _loading[key] = true;
    try {
      const data = await promotionsAPI.list(projectId);
      setPromotions(prev => {
        if (projectId) {
          return [...prev.filter(p => p.projectId !== projectId), ...data];
        }
        return data;
      });
      return data;
    } finally { _loading[key] = false; }
  }, []);

  const loadCampaigns = useCallback(async (projectId) => {
    const key = "campaigns_" + (projectId || "all");
    if (_loading[key]) return [];
    _loading[key] = true;
    try {
      const data = await campaignsAPI.list(projectId);
      setCampaigns(prev => {
        if (projectId) {
          return [...prev.filter(c => c.projectId !== projectId), ...data];
        }
        return data;
      });
      return data;
    } finally { _loading[key] = false; }
  }, []);


  const loadPrototypes = useCallback(async (arg) => {
    const projectId = typeof arg === "object" ? arg?.projectId : arg;
    const clientId = typeof arg === "object" ? arg?.clientId : undefined;
    const key = "prototypes_" + (clientId ? `client_${clientId}` : (projectId || "all"));
    if (_loading[key]) return [];
    _loading[key] = true;
    try {
      const data = await prototypesAPI.list({ projectId, clientId });
      setPrototypes(prev => {
        if (clientId) {
          return [...prev.filter(p => p.clientId !== clientId && !(p.sharedClientIds || []).includes(clientId)), ...data];
        }
        if (projectId) {
          return [...prev.filter(p => p.projectId !== projectId), ...data];
        }
        return data;
      });
      return data;
    } finally { _loading[key] = false; }
  }, []);

  const loadVersions = useCallback(async (promotionId) => {
    if (!promotionId) return [];
    const data = await versionsAPI.list(promotionId);
    setVersions(prev => [...prev.filter(v => v.promotionId !== promotionId), ...data]);
    return data;
  }, []);

  const loadComments = useCallback(async (promotionId) => {
    if (!promotionId) return [];
    const data = await commentsAPI.list(promotionId);
    setComments(prev => [...prev.filter(c => c.promotionId !== promotionId), ...data]);
    return data;
  }, []);

  const loadClients = useCallback(async () => {
    if (_loading.clients) return;
    _loading.clients = true;
    try {

      const data = session?.role === "client"
        ? await clientsAPI.me()
        : await clientsAPI.list();
      setClients(data);
      return data;
    } finally { _loading.clients = false; }
  }, [session]);

  const loadTypes = useCallback(async () => {
    if (_loading.types) return;
    _loading.types = true;
    try {
      const data = await typesAPI.list();
      setPromotionTypes(data);
      return data;
    } finally { _loading.types = false; }
  }, []);

  const loadNotifications = useCallback(async () => {
    if (_loading.notifications) return [];
    _loading.notifications = true;
    try {
      const data = await notificationsAPI.list();
      setNotifications(data);
      return data;
    } finally { _loading.notifications = false; }
  }, []);

  const markNotificationRead = useCallback(async (id) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    try {
      await notificationsAPI.markRead(id);
    } catch (e) { console.error(e); }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    try {
      await notificationsAPI.markAllRead();
    } catch (e) { console.error(e); }
  }, []);

  const markNotificationsReadForPromotion = useCallback(async (promotionId) => {
    if (!promotionId) return;
    let hadUnread = false;
    setNotifications(prev => prev.map(n => {
      if (n.promotionId === promotionId && !n.isRead) {
        hadUnread = true;
        return { ...n, isRead: true };
      }
      return n;
    }));
    if (!hadUnread) return;
    try {
      await notificationsAPI.markReadByPromotion(promotionId);
    } catch (e) { console.error(e); }
  }, []);

  // Real-time notifications via websocket
  useEffect(() => {
    if (!session) return;
    loadNotifications();

    const socket = connectSocket();
    const handleNewNotification = (n) => {
      setNotifications(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev]);
    };
    socket.on("notification:new", handleNewNotification);

    const handleSessionUpdated = ({ token, ...update }) => {
      if (token) saveToken(token);
      setSession(prev => prev ? { ...prev, ...update } : prev);
    };
    socket.on("session:updated", handleSessionUpdated);

    return () => {
      socket.off("notification:new", handleNewNotification);
      socket.off("session:updated", handleSessionUpdated);
      disconnectSocket();
    };
  }, [session, loadNotifications]);

  // Project mutations
  const createProject = useCallback(async (data, isFormData = false) => {
    const project = await projectsAPI.create(data, isFormData);
    setProjects(prev => [project, ...prev]);
    return project;
  }, []);

  const updateProject = useCallback(async (id, data, isFormData = false) => {
    const project = await projectsAPI.update(id, data, isFormData);
    setProjects(prev => prev.map(p => p.id === id ? project : p));
    return project;
  }, []);

  const deleteProject = useCallback(async (id) => {
    await projectsAPI.remove(id);
    setProjects(prev => prev.filter(p => p.id !== id));
    setPromotions(prev => prev.filter(p => p.projectId !== id));
    setCampaigns(prev => prev.filter(c => c.projectId !== id));
  }, []);

  // Campaign mutations
  const createCampaign = useCallback(async (data) => {
    const campaign = await campaignsAPI.create(data);
    setCampaigns(prev => [campaign, ...prev]);
    return campaign;
  }, []);

  const updateCampaign = useCallback(async (id, data) => {
    const campaign = await campaignsAPI.update(id, data);
    setCampaigns(prev => prev.map(c => c.id === id ? campaign : c));
    return campaign;
  }, []);

  const deleteCampaign = useCallback(async (id) => {
    await campaignsAPI.remove(id);
    setCampaigns(prev => prev.filter(c => c.id !== id));
    // Schema cascades: deleting a campaign deletes its linked promotions too (onDelete: Cascade)
    setPromotions(prev => prev.filter(p => p.campaignId !== id));
  }, []);

  // Prototype mutations
  const createPrototype = useCallback(async (data) => {
    const prototype = await prototypesAPI.create(data);
    setPrototypes(prev => [prototype, ...prev]);
    return prototype;
  }, []);

  const updatePrototype = useCallback(async (id, data) => {
    const prototype = await prototypesAPI.update(id, data);
    setPrototypes(prev => prev.map(p => p.id === id ? prototype : p));
    return prototype;
  }, []);

  const deletePrototype = useCallback(async (id) => {
    await prototypesAPI.remove(id);
    setPrototypes(prev => prev.filter(p => p.id !== id));
  }, []);

  // Promotion mutations
  const createPromotion = useCallback(async (data) => {
    const promo = await promotionsAPI.create(data);
    setPromotions(prev => [...prev, promo]);
    return promo;
  }, []);

  const updatePromotion = useCallback(async (id, data) => {
    const promo = await promotionsAPI.update(id, data);
    setPromotions(prev => prev.map(p => p.id === id ? promo : p));
    return promo;
  }, []);

  const updatePromotionStatus = useCallback(async (id, status) => {
    const promo = await promotionsAPI.updateStatus(id, status);
    setPromotions(prev => prev.map(p => p.id === id ? promo : p));
    return promo;
  }, []);

  const setPromotionVersion = useCallback(async (id, currentVersionId) => {
    const promo = await promotionsAPI.setVersion(id, currentVersionId);
    setPromotions(prev => prev.map(p => p.id === id ? promo : p));
    return promo;
  }, []);

  const deletePromotion = useCallback(async (id) => {
    await promotionsAPI.remove(id);
    setPromotions(prev => prev.filter(p => p.id !== id));
    setVersions(prev => prev.filter(v => v.promotionId !== id));
    setComments(prev => prev.filter(c => c.promotionId !== id));
  }, []);


  const reorderCampaignPromotions = useCallback(async (campaignId, promotionIds) => {
    const idPosition = new Map(promotionIds.map((id, i) => [id, i]));
    setPromotions(prev => {
      const inThisCampaign = prev
        .filter(p => p.campaignId === campaignId)
        .sort((a, b) => (idPosition.get(a.id) ?? 0) - (idPosition.get(b.id) ?? 0));
      const rest = prev.filter(p => p.campaignId !== campaignId);
      return [...rest, ...inThisCampaign];
    });
    await campaignsAPI.reorderPromotions(campaignId, promotionIds);
  }, []);

  // Version mutations
  const uploadVersions = useCallback(async (formData) => {
    const created = await versionsAPI.upload(formData);
    setVersions(prev => [...prev, ...created]);
    if (created[0]) {
      setPromotions(prev => prev.map(p =>
        p.id === created[0].promotionId
          ? { ...p, currentVersionId: created[0].id, status: "Pending Approval" }
          : p
      ));
    }
    return created;
  }, []);

  const deleteVersion = useCallback(async (id) => {
    await versionsAPI.remove(id);
    setVersions(prev => prev.filter(v => v.id !== id));
  }, []);


  const updateVersion = useCallback(async (id, payload, isFormData = false) => {
    const updated = await versionsAPI.update(id, payload, isFormData);
    setVersions(prev => prev.map(v => v.id === id ? updated : v));
    return updated;
  }, []);

  // Comment mutations
  const createComment = useCallback(async (promotionId, body, opts = {}) => {
    const comment = await commentsAPI.create(promotionId, body, opts);
    setComments(prev => [...prev, comment]);
    return comment;
  }, []);

  const updateComment = useCallback(async (id, body) => {
    const comment = await commentsAPI.update(id, body);
    setComments(prev => prev.map(c => c.id === id ? comment : c));
    return comment;
  }, []);

  const deleteComment = useCallback(async (id) => {
    await commentsAPI.remove(id);
    setComments(prev => prev.filter(c => c.id !== id));
  }, []);

  // Client mutations
  const createClient = useCallback(async (data, isFormData = false) => {
    const client = await clientsAPI.create(data, isFormData);
    setClients(prev => [...prev, client]);
    return client;
  }, []);

  const updateClient = useCallback(async (id, data, isFormData = false) => {
    const client = await clientsAPI.update(id, data, isFormData);
    setClients(prev => prev.map(c => c.id === id ? client : c));
    return client;
  }, []);

  const deleteClient = useCallback(async (id) => {
    await clientsAPI.remove(id);
    setClients(prev => prev.filter(c => c.id !== id));
  }, []);


  const toggleClientNotifications = useCallback(async (id, enabled) => {
    setClients(prev => prev.map(c => c.id === id ? { ...c, notificationsEnabled: enabled } : c));
    try {
      const res = await clientsAPI.setNotifications(id, enabled);
      setClients(prev => prev.map(c => c.id === id ? { ...c, notificationsEnabled: res.notificationsEnabled } : c));
      return res.notificationsEnabled;
    } catch (e) {
      setClients(prev => prev.map(c => c.id === id ? { ...c, notificationsEnabled: !enabled } : c)); // revert
      throw e;
    }
  }, []);

  // Type mutations
  const createType = useCallback(async (data) => {
    const type = await typesAPI.create(data);
    setPromotionTypes(prev => [...prev, type]);
    return type;
  }, []);

  const updateType = useCallback(async (id, data) => {
    const type = await typesAPI.update(id, data);
    setPromotionTypes(prev => prev.map(t => t.id === id ? type : t));
    return type;
  }, []);

  const deleteType = useCallback(async (id) => {
    await typesAPI.remove(id);
    setPromotionTypes(prev => prev.filter(t => t.id !== id));
  }, []);

  const setState = useCallback((patch) => {
    const p = typeof patch === "function" ? patch({}) : patch;
    if ("selectedProjectId" in p) setSelectedProjectId(p.selectedProjectId);
    if ("selectedPromotionId" in p) setSelectedPromotionId(p.selectedPromotionId);
    if ("calendarProjectFilter" in p) setCalendarProjectFilter(p.calendarProjectFilter);
    if ("promotionTypes" in p) setPromotionTypes(p.promotionTypes);
    if ("clients" in p) setClients(p.clients);
    if ("projects" in p) setProjects(p.projects);
    if ("promotions" in p) setPromotions(p.promotions);
    if ("campaigns" in p) setCampaigns(p.campaigns);
    if ("prototypes" in p) setPrototypes(p.prototypes);
    if ("versions" in p) setVersions(p.versions);
    if ("comments" in p) setComments(p.comments);
    if ("notifications" in p) setNotifications(p.notifications);
  }, []);

  const state = {
    session, sessionLoading,
    projects, promotions, campaigns, prototypes, versions, comments, clients,
    seoProjects, seoKeywords, seoBacklinks, seoClients, promotionTypes, notifications,
    selectedProjectId, selectedPromotionId, calendarProjectFilter,
  };

  const loadVersionsForPromotions = useCallback(async (promotionIds) => {
    if (!promotionIds?.length) return;
    const results = await Promise.allSettled(
      promotionIds.map(id => versionsAPI.list(id))
    );
    const allVersions = results
      .filter(r => r.status === "fulfilled")
      .flatMap(r => r.value);
    setVersions(prev => {
      const filtered = prev.filter(v => !promotionIds.includes(v.promotionId));
      return [...filtered, ...allVersions];
    });
  }, []);

  // Helper: is current user admin-level?
  const isAdminRole = (role) => ["admin", "super_admin"].includes(role);

  return (
    <AppContext.Provider value={{
      state, setState, statusConfig, campaignStatusConfig, campaignObjectiveOptions,
      prototypeStatusConfig, prototypeTypeOptions, isAdminRole,
      login, logout, toggleNotifications,
      loadProjects, loadPromotions, loadCampaigns, loadPrototypes, loadVersions, loadComments, loadClients, loadTypes,
      loadSeoProjects, loadSeoKeywords, loadSeoBacklinks, searchSeoKeyword, deleteSeoKeyword,
      loadSeoClients, linkSeoClients, loadSeoProjectsForClient, getSeoProjectForClient,
      createSeoProject, updateSeoProject, deleteSeoProject,
      createProject, updateProject, deleteProject,
      createCampaign, updateCampaign, deleteCampaign,
      createPrototype, updatePrototype, deletePrototype,
      createPromotion, updatePromotion, updatePromotionStatus, setPromotionVersion, deletePromotion, reorderCampaignPromotions,
      uploadVersions, deleteVersion, updateVersion,
      createComment, updateComment, deleteComment,
      createClient, updateClient, deleteClient, toggleClientNotifications,
      createType, updateType, deleteType,
      loadVersionsForPromotions,
      loadNotifications, markNotificationRead, markAllNotificationsRead, markNotificationsReadForPromotion,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}