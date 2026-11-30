import { request } from "./core/http";

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoContentAPI = {
  summary: (seoProjectId, clientId) =>
    request("GET", `/api/seo/content/summary${buildQuery({ seoProjectId, clientId })}`),
  startCrawl: ({ seoProjectId, clientId }) =>
    request("POST", "/api/seo/content/crawls", { seoProjectId, clientId }),
  crawls: (seoProjectId, clientId) =>
    request("GET", `/api/seo/content/crawls${buildQuery({ seoProjectId, clientId })}`),
  latestCrawl: (seoProjectId, clientId) =>
    request("GET", `/api/seo/content/crawls/latest${buildQuery({ seoProjectId, clientId })}`),
  crawl: (crawlId, seoProjectId, clientId) =>
    request("GET", `/api/seo/content/crawls/${crawlId}${buildQuery({ seoProjectId, clientId })}`),
  pages: (params) =>
    request("GET", `/api/seo/content/pages${buildQuery(params)}`),
  page: (pageId, seoProjectId, clientId) =>
    request("GET", `/api/seo/content/pages/${pageId}${buildQuery({ seoProjectId, clientId })}`),
  updateStatus: (pageId, { seoProjectId, clientId, status }) =>
    request("PATCH", `/api/seo/content/pages/${pageId}/status`, { seoProjectId, clientId, status }),
  recrawlPage: (pageId, { seoProjectId, clientId }) =>
    request("POST", `/api/seo/content/pages/${pageId}/recrawl`, { seoProjectId, clientId }),
};
