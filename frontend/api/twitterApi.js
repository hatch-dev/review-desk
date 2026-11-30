import { request } from "./core/http";

export const twitterAPI = {
  // Returns { authorizeUrl }. Pass promotionId when kicking this off from the
  // Promotion Review page so the OAuth callback can send the user straight
  // back to that same promotion instead of the generic Clients page.
  getConnectUrl: (clientId, promotionId) => {
    const params = new URLSearchParams({ clientId });
    if (promotionId) params.set("promotionId", promotionId);
    return request("GET", `/api/twitter/connect/start?${params.toString()}`);
  },
  listAccounts: (clientId) => request("GET", `/api/twitter/accounts?clientId=${clientId}`),
  disconnect: (accountId) => request("DELETE", `/api/twitter/accounts/${accountId}`),
  // Manual "Post on X (Twitter)" — accountId is the one the user picked.
  publishPromotion: (promotionId, accountId) =>
    request("POST", `/api/twitter/promotions/${promotionId}/publish`, { accountId }),
};
