import { adminAPI } from "./roles/adminApi";
import { request } from "./core/http";

export const clientsAPI = {
  ...adminAPI.clients,
  me: () => request("GET", "/api/clients/me"),
};