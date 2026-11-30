import { request } from "../core/http";

export const superAdminAPI = {
  listAdmins:   ()           => request("GET",    "/api/super-admin/admins"),
  createAdmin:  (data)       => request("POST",   "/api/super-admin/admins", data),
  updateAdmin:  (id, data)   => request("PUT",    `/api/super-admin/admins/${id}`, data),
  deleteAdmin:  (id)         => request("DELETE", `/api/super-admin/admins/${id}`),
  listClients:  ()           => request("GET",    "/api/super-admin/clients"),
  // action: "assign" adds adminId as one of this client's managers without
  // touching its other managers; "unassign" removes just that one admin.
  assignClient: (id, adminId, action) => request("PUT", `/api/super-admin/clients/${id}/assign`, { adminId, action }),
  // Counts used by the Admins page overview chart (clients / admins / super admins)
  getOverview:  ()           => request("GET",    "/api/super-admin/overview"),
};
