import { request } from "./core/http";

export const versionsAPI = {
  list: (promotionId) => request("GET", `/api/versions?promotionId=${promotionId}`),
  upload: (formData) => request("POST", "/api/versions/upload", formData, true),
  uploadHtml: (payload) => request("POST", "/api/versions/upload/html", payload),
  updateHtml: (id, payload) => request("PUT", `/api/versions/${id}`, payload),
  // Generic update for any file type — label / notes / caption (single-slide content).
  update: (id, payload, isFormData = false) => request("PUT", `/api/versions/${id}`, payload, isFormData),
  remove: (id) => request("DELETE", `/api/versions/${id}`),
};
