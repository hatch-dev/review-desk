import { request } from "./core/http";

export const publicAPI = {
  getCampaign: (token) => request("GET", `/api/public/campaigns/${token}`),
  getPromotion: (id, token) => request("GET", `/api/public/promotions/${id}?token=${encodeURIComponent(token)}`),
  getPromotionByShareToken: (shareToken) => request("GET", `/api/public/promotion-share/${shareToken}`),
  getPrototypeByShareToken: (shareToken) => request("GET", `/api/public/prototype-share/${shareToken}`),
};