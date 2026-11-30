import { request } from "./core/http";

export const commentsAPI = {
  list: (promotionId) => request("GET", `/api/comments?promotionId=${promotionId}`),
  create: (promotionId, body, opts = {}) => request("POST", "/api/comments", { promotionId, body, silent: !!opts.silent }),
  update: (id, body) => request("PUT", `/api/comments/${id}`, { body }),
  remove: (id) => request("DELETE", `/api/comments/${id}`),
};