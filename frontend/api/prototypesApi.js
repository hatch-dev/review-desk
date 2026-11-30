import { request } from "./core/http";

export const prototypesAPI = {
  list: (params) => {
    const clientId = typeof params === "object" ? params?.clientId : undefined;
    const projectId = typeof params === "object" ? params?.projectId : params;
    const qs = new URLSearchParams();
    if (clientId) qs.set("clientId", clientId);
    if (projectId) qs.set("projectId", projectId);
    const query = qs.toString();
    return request("GET", `/api/prototypes${query ? `?${query}` : ""}`);
  },
  get: (id) => request("GET", `/api/prototypes/${id}`),
  create: (data) => request("POST", "/api/prototypes", data),
  update: (id, data) => request("PUT", `/api/prototypes/${id}`, data),
  remove: (id) => request("DELETE", `/api/prototypes/${id}`),
  setClients: (id, clientIds) => request("PUT", `/api/prototypes/${id}/clients`, { clientIds }),
  uploadImage: (formData) => request("POST", "/api/prototypes/upload-image", formData, true),

  // Public share link for a prototype 
  getShareStatus: (id) => request("GET", `/api/prototypes/${id}/share`),
  generateShareLink: (id) => request("POST", `/api/prototypes/${id}/share`),
  setShareEnabled: (id, enabled) => request("PATCH", `/api/prototypes/${id}/share`, { enabled }),
  revokeShareLink: (id) => request("DELETE", `/api/prototypes/${id}/share`),
};