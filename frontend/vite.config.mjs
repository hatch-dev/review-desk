import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The app's router is mounted at <BrowserRouter basename="/review-desk"> (App.jsx),
// so Vite must serve and build under the same base path.
// Open the dev server at http://localhost:5173/review-desk/
const BASE = "/review-desk/";

// Vite only serves the exact base ("/review-desk/") and shows a "did you mean
// to visit /review-desk/?" page for "/review-desk" (no trailing slash) or "/".
// Redirect those to the base so the app loads directly. Dev/preview servers
// only — production routing is handled by the hosting server, not Vite.
function redirectToBase() {
  const noSlash = BASE.slice(0, -1); // "/review-desk"
  const middleware = (req, res, next) => {
    const [pathname, query] = (req.url || "").split("?");
    if (pathname === "/" || pathname === noSlash) {
      res.statusCode = 302;
      res.setHeader("Location", BASE + (query ? `?${query}` : ""));
      return res.end();
    }
    next();
  };
  return {
    name: "redirect-to-base",
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [react(), redirectToBase()],
});
