import { request } from "./core/http";

export const linkedinAPI = {
  // Returns { authorizeUrl }. Pass promotionId when kicking this off from the
  // Promotion Review page so the OAuth callback can send the user straight
  // back to that same promotion instead of the generic Clients page.
  getConnectUrl: (clientId, promotionId) => {
    const params = new URLSearchParams({ clientId });
    if (promotionId) params.set("promotionId", promotionId);
    return request("GET", `/api/linkedin/connect/start?${params.toString()}`);
  },
  listAccounts: (clientId) => request("GET", `/api/linkedin/accounts?clientId=${clientId}`),
  syncPages: (accountId) => request("POST", `/api/linkedin/accounts/${accountId}/sync-pages`),
  disconnect: (accountId) => request("DELETE", `/api/linkedin/accounts/${accountId}`),
  // Manual "Post on LinkedIn" 
  publishPromotion: (promotionId) => request("POST", `/api/linkedin/promotions/${promotionId}/publish`),
};