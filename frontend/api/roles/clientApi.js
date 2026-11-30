import { request } from "../core/http";

export const clientAPI = {
  profile: () => request("GET", "/api/client/profile"),
};
