export { saveToken, clearToken, imageUrl } from "../api/core/http";
export { authAPI } from "../api/authApi";
export { projectsAPI } from "../api/projectsApi";
// seoProjectsAPI / seoKeywordsAPI / seoBacklinksAPI are kept: they back
// ClientDetailPage's "Running SEO" tab (part of the Clients module), which
// reads this data via AppContext. The rest of the SEO Dashboard's API
// modules (tasks, to-dos, content, reports, analytics, search console,
// report feedback, website authority, technical reports/comments) were
// removed along with the SEO Dashboard frontend.
export { seoProjectsAPI } from "../api/seoProjectsApi";
// Manages which existing clients are associated with the SEO Dashboard's
// own Clients list (see SeoClientsPage) — separate from seoProjectsAPI,
// which manages that client's actual SEO projects.
export { seoClientsAPI } from "../api/seoClientsApi";
export { seoKeywordsAPI } from "../api/seoKeywordsApi";
export { seoBacklinksAPI } from "../api/seoBacklinksApi";
export { seoContentAPI } from "../api/seoContentApi";
export { seoTechnicalAPI } from "../api/seoTechnicalApi";
export { campaignsAPI } from "../api/campaignsApi";
export { prototypesAPI } from "../api/prototypesApi";
export { prototypeCommentsAPI } from "../api/prototypeCommentsApi";
export { prototypeVersionsAPI } from "../api/prototypeVersionsApi";
export { prototypeShapesAPI } from "../api/prototypeShapesApi";
export { publicAPI } from "../api/publicApi"; 
export { promotionsAPI } from "../api/promotionsApi";
export { versionsAPI } from "../api/versionsApi";
export { commentsAPI } from "../api/commentsApi";
export { clientsAPI } from "../api/clientsApi";
export { typesAPI } from "../api/typesApi";
export { notificationsAPI } from "../api/notificationsApi";
export { superAdminAPI } from "../api/roles/superAdminApi";
export { adminAPI } from "../api/roles/adminApi";
export { clientAPI } from "../api/roles/clientApi";