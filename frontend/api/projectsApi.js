import { request } from "./core/http";

export const projectsAPI = {
  list: () => request("GET", "/api/projects"),
  get: (id) => request("GET", `/api/projects/${id}`),
  create: (data, isFormData = false) => request("POST", "/api/projects", data, isFormData),
  update: (id, data, isFormData = false) => request("PUT", `/api/projects/${id}`, data, isFormData),
  remove: (id) => request("DELETE", `/api/projects/${id}`),
};
