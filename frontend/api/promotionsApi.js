import { request } from "./core/http";

export const promotionsAPI = {
  list: (projectId) => request("GET", `/api/promotions${projectId ? `?projectId=${projectId}` : ""}`),
  get: (id) => request("GET", `/api/promotions/${id}`),
  create: (data) => request("POST", "/api/promotions", data),
  update: (id, data) => request("PUT", `/api/promotions/${id}`, data),
  updateStatus: (id, status) => request("PATCH", `/api/promotions/${id}/status`, { status }),
  setVersion: (id, currentVersionId) => request("PATCH", `/api/promotions/${id}/version`, { currentVersionId }),
  remove: (id) => request("DELETE", `/api/promotions/${id}`),

  // Public link sharing for a single promotion (admin only)
  getShareStatus: (id) => request("GET", `/api/promotions/${id}/share`),
  generateShareLink: (id) => request("POST", `/api/promotions/${id}/share`),
  setShareEnabled: (id, enabled) => request("PATCH", `/api/promotions/${id}/share`, { enabled }),
  revokeShareLink: (id) => request("DELETE", `/api/promotions/${id}/share`),
  // Toggles whether the "Feedback" box shows on this promotion's own public link
  setFeedbackEnabled: (id, enabled) => request("PATCH", `/api/promotions/${id}/feedback`, { enabled }),
};