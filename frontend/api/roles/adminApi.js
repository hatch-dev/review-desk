import { request } from "../core/http";

export const adminAPI = {
  clients: {
    list: () => request("GET", "/api/admin/clients"),
    create: (data, isFormData = false) => request("POST", "/api/admin/clients", data, isFormData),
    update: (id, data, isFormData = false) => request("PUT", `/api/admin/clients/${id}`, data, isFormData),
    remove: (id) => request("DELETE", `/api/admin/clients/${id}`),
    // Toggles the client's EMAIL notifications only — in-app/website
    // notifications keep showing regardless of this setting.
    setNotifications: (id, enabled) => request("PATCH", `/api/admin/clients/${id}/notifications`, { enabled }),
  },
  types: {
    list: () => request("GET", "/api/admin/types"),
    create: (data) => request("POST", "/api/admin/types", data),
    update: (id, data) => request("PUT", `/api/admin/types/${id}`, data),
    remove: (id) => request("DELETE", `/api/admin/types/${id}`),
  },
};
