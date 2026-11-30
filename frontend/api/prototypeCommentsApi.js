import { request } from "./core/http";

// Figma-style pinned comments for the Prototype "Review" view.
// A top-level comment carries x/y (percentage position on the canvas);
// a reply carries parentId instead and inherits its parent's pin.
export const prototypeCommentsAPI = {
  list: (prototypeId) => request("GET", `/api/prototypes/${prototypeId}/comments`),
  create: (prototypeId, data) => request("POST", `/api/prototypes/${prototypeId}/comments`, data),
  update: (commentId, data) => request("PUT", `/api/prototypes/comments/${commentId}`, data),
  remove: (commentId) => request("DELETE", `/api/prototypes/comments/${commentId}`),
};