import { request } from "./core/http";

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const seoTechnicalAPI = {
  summary: (seoProjectId, clientId) =>
    request("GET", `/api/seo/technical/summary${buildQuery({ seoProjectId, clientId })}`),
  startCrawl: ({ seoProjectId, clientId }) =>
    request("POST", "/api/seo/technical/crawls", { seoProjectId, clientId }),
  crawls: (seoProjectId, clientId) =>
    request("GET", `/api/seo/technical/crawls${buildQuery({ seoProjectId, clientId })}`),
  latestCrawl: (seoProjectId, clientId) =>
    request("GET", `/api/seo/technical/crawls/latest${buildQuery({ seoProjectId, clientId })}`),
  crawl: (crawlId, seoProjectId, clientId) =>
    request("GET", `/api/seo/technical/crawls/${crawlId}${buildQuery({ seoProjectId, clientId })}`),
  issues: (params) =>
    request("GET", `/api/seo/technical/issues${buildQuery(params)}`),
  urls: (params) =>
    request("GET", `/api/seo/technical/urls${buildQuery(params)}`),
  url: (urlId, seoProjectId, clientId) =>
    request("GET", `/api/seo/technical/urls/${urlId}${buildQuery({ seoProjectId, clientId })}`),
  recrawlUrl: (urlId, { seoProjectId, clientId }) =>
    request("POST", `/api/seo/technical/urls/${urlId}/recrawl`, { seoProjectId, clientId }),
};
