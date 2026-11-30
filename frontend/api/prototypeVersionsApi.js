import { request } from "./core/http";

export const prototypeVersionsAPI = {
  list: (prototypeId) => request("GET", `/api/prototypes/${prototypeId}/versions`),
  remove: (prototypeId, versionId) => request("DELETE", `/api/prototypes/${prototypeId}/versions/${versionId}`),
  rename: (prototypeId, versionId, versionLabel) =>
    request("PATCH", `/api/prototypes/${prototypeId}/versions/${versionId}`, { versionLabel }),
};