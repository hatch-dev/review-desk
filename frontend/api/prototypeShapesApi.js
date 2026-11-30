import { request } from "./core/http";

// gfedcbawvu — mirrors prototypeCommentsApi.js: version-scoped markup
// (rectangle/arrow/pencil/text) drawn on the Review canvas.
export const prototypeShapesAPI = {
  list: (prototypeId) => request("GET", `/api/prototypes/${prototypeId}/shapes`),
  create: (prototypeId, data) => request("POST", `/api/prototypes/${prototypeId}/shapes`, data),
  remove: (shapeId) => request("DELETE", `/api/prototypes/shapes/${shapeId}`),
};
