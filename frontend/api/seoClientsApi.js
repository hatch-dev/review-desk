import { request } from "./core/http";

// The SEO Dashboard is not a separate client database — every SEO client is
// still a row in the main Clients table. These endpoints only manage which
// existing clients are *associated* with the SEO Dashboard:
//   - list(): clients already linked to the SEO Dashboard (for the
//     "List of SEO clients" table).
//   - link(clientIds): associates one or more *existing* clients (picked
//     from the main Clients database) with the SEO Dashboard. This never
//     creates or duplicates a Client row — it only creates the association,
//     and is safe to call again with ids that are already linked.
// Creating a brand-new SEO client still goes through the normal
// POST /api/admin/clients (see clientsAPI.create) with an extra
// `seoClient` flag — see AddClientButton/Modal in SeoClientsPage.
export const seoClientsAPI = {
  list: () => request("GET", "/api/seo/clients"),
  link: (clientIds) => request("POST", "/api/seo/clients", { clientIds }),
  getOne: (clientId) => request("GET", `/api/seo/clients/${clientId}`),
};
