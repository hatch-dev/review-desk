// Google Search Console for an SEO project — restored from the live build (Oct 27).
// Backend: backend/lib/seoSearchConsoleRoutes.js (mounted under /api/seo).
import { request } from "./core/http";

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoSearchConsoleAPI = {
  status: (seoProjectId, clientId) =>
    request("GET", `/api/seo/search-console/status${buildQuery({ seoProjectId, clientId })}`),
  connectStart: (seoProjectId, clientId, mode) =>
    request("GET", `/api/seo/search-console/connect/start${buildQuery({ seoProjectId, clientId, mode })}`),
  finalize: (seoProjectId, clientId, grant) =>
    request("POST", "/api/seo/search-console/connect/finalize", { seoProjectId, clientId, grant }),
  disconnect: (seoProjectId, clientId) =>
    request("DELETE", `/api/seo/search-console/connection${buildQuery({ seoProjectId, clientId })}`),
  properties: (seoProjectId, clientId) =>
    request("GET", `/api/seo/search-console/properties${buildQuery({ seoProjectId, clientId })}`),
  selectProperty: (seoProjectId, clientId, siteUrl) =>
    request("PUT", "/api/seo/search-console/property", { seoProjectId, clientId, siteUrl }),
  websiteAuthorizationLink: (seoProjectId, clientId) =>
    request("POST", "/api/seo/search-console/website-authorization", { seoProjectId, clientId }),
  removeWebsiteAuthorization: (seoProjectId, clientId, authorizationId) =>
    request("DELETE", "/api/seo/search-console/website-authorization", { seoProjectId, clientId, authorizationId }),
  setupStart: (seoProjectId, clientId) =>
    request("POST", "/api/seo/search-console/setup/start", { seoProjectId, clientId }),
  setupVerify: (seoProjectId, clientId, params = {}) =>
    request("POST", "/api/seo/search-console/setup/verify", { seoProjectId, clientId, ...params }),
  run: (seoProjectId, clientId, params = {}) =>
    request("POST", "/api/seo/search-console/run", { seoProjectId, clientId, ...params }),
  performance: (seoProjectId, clientId, params = {}) =>
    request("GET", `/api/seo/search-console/performance${buildQuery({ seoProjectId, clientId, ...params })}`),
};
