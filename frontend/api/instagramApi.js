import { request } from "./core/http";

export const instagramAPI = {
  // Returns { authorizeUrl }. Pass promotionId when kicking this off from the
  // Promotion Review page so the OAuth callback can send the user straight
  // back to that same promotion instead of the generic Clients page.
  getConnectUrl: (clientId, promotionId) => {
    const params = new URLSearchParams({ clientId });
    if (promotionId) params.set("promotionId", promotionId);
    return request("GET", `/api/instagram/connect/start?${params.toString()}`);
  },
  listAccounts: (clientId) => request("GET", `/api/instagram/accounts?clientId=${clientId}`),
  disconnect: (accountId) => request("DELETE", `/api/instagram/accounts/${accountId}`),
  // Manual "Post on Instagram" — accountId is the one the user picked.
  publishPromotion: (promotionId, accountId) =>
    request("POST", `/api/instagram/promotions/${promotionId}/publish`, { accountId }),
};
