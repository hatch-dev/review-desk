import { request } from "./core/http";

export const notificationsAPI = {
  list: () => request("GET", "/api/notifications"),
  unreadCount: () => request("GET", "/api/notifications/unread-count"),
  markRead: (id) => request("PATCH", `/api/notifications/${id}/read`),
  markAllRead: () => request("PATCH", "/api/notifications/read-all"),
  markReadByPromotion: (promotionId) =>
    request("PATCH", `/api/notifications/read-by-promotion/${promotionId}`),
};
