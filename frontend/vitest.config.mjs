import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Unit/component tests (Vitest + jsdom). Kept separate from vite.config.mjs so
// the app's dev/build configuration is untouched. Playwright E2E tests live in
// e2e/ and are run with `npm run test:e2e`.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{js,jsx}"],
    restoreMocks: true,
  },
});
