// SEO Documents API — restored from the live build (Oct 27).
// Backed by backend/lib/seoDocumentRoutes.js (/api/seo/documents).
import { request, getToken, imageUrl } from "./core/http";

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

// Downloads/previews stream the file through the API, so allow up to 2 minutes.
const FILE_TIMEOUT_MS = 120000;

export const seoDocumentsAPI = {
  list: (seoProjectId, clientId) =>
    request("GET", `/api/seo/documents${buildQuery({ seoProjectId, clientId })}`),

  upload: (seoProjectId, clientId, { name, type, description, file }) => {
    const form = new FormData();
    form.append("seoProjectId", seoProjectId);
    form.append("clientId", clientId);
    form.append("name", name);
    form.append("type", type);
    if (description) form.append("description", description);
    form.append("file", file);
    return request("POST", "/api/seo/documents", form, true);
  },

  remove: (seoProjectId, clientId, documentId) =>
    request("DELETE", `/api/seo/documents/${documentId}${buildQuery({ seoProjectId, clientId })}`),

  // Returns the file as a Blob. disposition: "attachment" (download) or "inline" (preview).
  fetchFile: async (seoProjectId, clientId, documentId, disposition = "attachment") => {
    // imageUrl() prefixes the API base URL exactly like the live build's URL helper.
    const url = imageUrl(`/api/seo/documents/${documentId}/file${buildQuery({ seoProjectId, clientId, disposition })}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FILE_TIMEOUT_MS);
    try {
      const token = getToken();
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
      if (!res.ok) {
        let body = {};
        try {
          body = await res.json();
        } catch {
          /* non-JSON error body */
        }
        const err = new Error(body.error || `Request failed (${res.status})`);
        if (body.code) err.code = body.code;
        throw err;
      }
      return await res.blob();
    } catch (err) {
      if (err.name === "AbortError") throw new Error("Request timed out. Please check your connection.");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },
};
