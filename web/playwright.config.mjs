import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const api = "http://127.0.0.1:5501";
const web = "http://127.0.0.1:5500";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  // Admin workflows share the seeded venue, authentication quotas and fixture cleanup.
  workers: 1,
  globalTeardown: "./e2e/operations-cleanup.mjs",
  outputDir: ".next/lifecycle-test-results",
  use: {
    baseURL: web,
    browserName: "chromium",
    ...(process.env.DASHBOARD_BROWSER_CHANNEL && { channel: process.env.DASHBOARD_BROWSER_CHANNEL }),
  },
  webServer: [
    {
      command: "node --env-file-if-exists=.env.scratch tests/helpers/lifecycle-web-server.mjs",
      cwd: fileURLToPath(new URL("../server", import.meta.url)),
      url: `${api}/api/v1/__test/fixture`,
    },
    {
      command: "npm run start -- --hostname 127.0.0.1 --port 5500",
      env: { API_BASE_URL: api, COOKIE_SECURE: "false", NEXT_TELEMETRY_DISABLED: "1" },
      url: `${web}/admin/login`,
    },
  ],
});
