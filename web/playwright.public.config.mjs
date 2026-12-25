import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:5502";

export default defineConfig({
  testDir: "./e2e-public",
  outputDir: ".next/public-test-results",
  use: {
    baseURL,
    browserName: "chromium",
    ...(process.env.GALLERY_BROWSER_CHANNEL && { channel: process.env.GALLERY_BROWSER_CHANNEL }),
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 5502",
    env: { NEXT_TELEMETRY_DISABLED: "1" },
    url: `${baseURL}/gallery`,
    reuseExistingServer: true,
  },
});
