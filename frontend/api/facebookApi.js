import { request } from "./core/http";

export const facebookAPI = {
  // Returns { authorizeUrl }. Pass promotionId when kicking this off from the
  // Promotion Review page so the OAuth callback can send the user straight
  // back to that same promotion instead of the generic Clients page.
  getConnectUrl: (clientId, promotionId) => {
    const params = new URLSearchParams({ clientId });
    if (promotionId) params.set("promotionId", promotionId);
    return request("GET", `/api/facebook/connect/start?${params.toString()}`);
  },
  listAccounts: (clientId) => request("GET", `/api/facebook/accounts?clientId=${clientId}`),
  syncPages: (accountId) => request("POST", `/api/facebook/accounts/${accountId}/sync-pages`),
  disconnect: (accountId) => request("DELETE", `/api/facebook/accounts/${accountId}`),
  // Manual "Post on Facebook"
  publishPromotion: (promotionId) => request("POST", `/api/facebook/promotions/${promotionId}/publish`),
};
