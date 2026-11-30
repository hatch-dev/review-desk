import { request } from "./core/http";

export const campaignsAPI = {
  list: (projectId) => request("GET", `/api/campaigns${projectId ? `?projectId=${projectId}` : ""}`),
  get: (id) => request("GET", `/api/campaigns/${id}`),
  create: (data) => request("POST", "/api/campaigns", data),
  update: (id, data) => request("PUT", `/api/campaigns/${id}`, data),
  remove: (id) => request("DELETE", `/api/campaigns/${id}`),

  // Public link sharing (admin only)
  getShareStatus: (id) => request("GET", `/api/campaigns/${id}/share`),
  generateShareLink: (id) => request("POST", `/api/campaigns/${id}/share`),
  setShareEnabled: (id, enabled) => request("PATCH", `/api/campaigns/${id}/share`, { enabled }),
  revokeShareLink: (id) => request("DELETE", `/api/campaigns/${id}/share`),
  // Toggles whether the "Feedback" box shows on the public (no-login) link
  setFeedbackEnabled: (id, enabled) => request("PATCH", `/api/campaigns/${id}/feedback`, { enabled }),
  // Drag-and-drop reorder — promotionIds is every promotion in this
  // campaign, in the new desired order.
  reorderPromotions: (id, promotionIds) => request("PATCH", `/api/campaigns/${id}/promotions-order`, { promotionIds }),
};