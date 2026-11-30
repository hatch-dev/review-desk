import { request } from "./core/http";

export const seoProjectsAPI = {
  // All SEO projects across every client this admin can see (used by the
  // main Clients module's "Running SEO" tab) — every project returned here
  // already belongs to a client that's been explicitly added to the SEO
  // Dashboard, enforced server-side at creation time.
  list: () => request("GET", "/api/seo/projects"),
  // Strictly this client's SEO projects — the server verifies the client
  // is actually associated with the SEO Dashboard first and 404s if not.
  listForClient: (clientId) => request("GET", `/api/seo/clients/${clientId}/projects`),
  // Verifies BOTH that the client belongs to the SEO Dashboard and that
  // the project belongs to that specific client.
  getForClient: (clientId, projectId) => request("GET", `/api/seo/clients/${clientId}/projects/${projectId}`),
  create: (data) => request("POST", "/api/seo/projects", data),
  update: (id, data) => request("PATCH", `/api/seo/projects/${id}`, data),
  remove: (id) => request("DELETE", `/api/seo/projects/${id}`),
};