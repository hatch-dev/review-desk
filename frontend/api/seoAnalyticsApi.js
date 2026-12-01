import { request } from "./core/http";

// SEO Analytics — restored from the live build (Oct 27).
// Backend: backend/lib/seoAnalyticsRoutes.js
function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoAnalyticsAPI = {
  overview: (seoProjectId, clientId) =>
    request("GET", `/api/seo/analytics/overview${buildQuery({ seoProjectId, clientId })}`),
  keywords: (seoProjectId, clientId, filter) =>
    request("GET", `/api/seo/analytics/keywords${buildQuery({ seoProjectId, clientId, filter })}`),
  technical: (seoProjectId, clientId, category) =>
    request("GET", `/api/seo/analytics/technical${buildQuery({ seoProjectId, clientId, category })}`),
};
