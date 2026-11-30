import { request } from "./core/http";

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoBacklinksAPI = {
  list: (seoProjectId, period) => request("GET", `/api/seo/backlinks${buildQuery({ seoProjectId, period })}`),
  get: (id) => request("GET", `/api/seo/backlinks/${id}`),
  search: ({ seoProjectId, clientId }) => request("POST", "/api/seo/backlinks/search", { seoProjectId, clientId }),
  latest: (seoProjectId, clientId) => request("GET", `/api/seo/backlinks/latest${buildQuery({ seoProjectId, clientId })}`),
  snapshots: (seoProjectId, clientId) => request("GET", `/api/seo/backlinks/snapshots${buildQuery({ seoProjectId, clientId })}`),
  report: (seoProjectId, clientId) => request("GET", `/api/seo/backlinks/report${buildQuery({ seoProjectId, clientId })}`),
};
