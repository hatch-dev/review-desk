import { request } from "./core/http";

// SEO Website Authority — restored from the live build (Oct 27).
// Backend: backend/lib/seoWebsiteAuthorityRoutes.js
function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoWebsiteAuthorityAPI = {
  // Saved data only — never triggers a new Crawly request.
  latest: (seoProjectId, clientId) =>
    request("GET", `/api/seo/website-authority/latest${buildQuery({ seoProjectId, clientId })}`),
  // Runs a new Crawly check (Open PageRank fallback), subject to the server cooldown.
  check: ({ seoProjectId, clientId }) =>
    request("POST", "/api/seo/website-authority/check", { seoProjectId, clientId }),
};
