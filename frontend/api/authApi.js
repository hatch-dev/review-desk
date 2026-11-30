import { request } from "./core/http";

export const authAPI = {
  login: (email, password) => request("POST", "/api/auth/login", { email, password }),
  me: () => request("GET", "/api/auth/me"),
  setNotificationsEnabled: (enabled) => request("PATCH", "/api/auth/notifications", { enabled }),
};
