// import { adminAPI } from "./roles/adminApi";
// export const typesAPI = adminAPI.types;

import { request } from "../api/core/http";

// IMPORTANT: prefix with /api
export const typesAPI = {
  list: () => request("GET", "/api/types"),

  create: (data) => request("POST", "/api/types", data),

  update: (id, data) => request("PUT", `/api/types/${id}`, data),

  remove: (id) => request("DELETE", `/api/types/${id}`),
};
