// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { defineConfig, devices } from "@playwright/test";

// Chromium-only (WebCodecs; 04 §1). Not in the ring; run with `pnpm --filter motionchart test:e2e`.
// Port held → set PORT, never kill. MC_CHROMIUM points at a host browser when Playwright's own build
// is not installed (cloud host: MC_CHROMIUM=/opt/pw-browsers/chromium).
const port = process.env.PORT ?? "4732";
const baseURL = `http://127.0.0.1:${port}`;
const executablePath = process.env.MC_CHROMIUM;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: executablePath ? { executablePath } : {},
      },
    },
  ],
  webServer: {
    command: `pnpm run build && pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
