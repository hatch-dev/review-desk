import { request } from "./core/http";

function buildQuery({ seoProjectId, period } = {}) {
  const params = new URLSearchParams();
  if (seoProjectId) params.set("seoProjectId", seoProjectId);
  if (period) params.set("period", period);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const seoKeywordsAPI = {
  list: (seoProjectId, period) => request("GET", `/api/seo/keywords${buildQuery({ seoProjectId, period })}`),
  get: (id) => request("GET", `/api/seo/keywords/${id}`),
  create: (data) => request("POST", "/api/seo/keywords", data),
  search: (data) => request("POST", "/api/seo/keywords/search", data),
  update: (id, data) => request("PATCH", `/api/seo/keywords/${id}`, data),
  remove: (id) => request("DELETE", `/api/seo/keywords/${id}`),
};