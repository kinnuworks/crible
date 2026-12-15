import { defineConfig } from "@playwright/test";

// The demo path runs against a production build of the app. It records a video of the flow,
// kept as the rough cut for the demo film.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  outputDir: ".kit/e2e",
  use: { baseURL: "http://localhost:3127", video: "on", viewport: { width: 1280, height: 800 } },
  webServer: { command: "npx next start -p 3127", port: 3127, reuseExistingServer: false, timeout: 60_000 },
});
