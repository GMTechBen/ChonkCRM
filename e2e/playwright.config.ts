import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the real apps in a browser against the running stack.
// The API must be reachable at API_URL (default :8080 — `make up`). Playwright
// auto-starts the admin (5173) and portal (5174) dev servers and points them at
// the API via VITE_API_URL, so the browser and the fixtures hit the same backend.
//
// CI overrides API_URL (dind → http://docker:8080) and sets CI=1, which starts
// fresh dev servers instead of reusing whatever is running locally.
//
// Run: cd e2e && npm test   (or: make test-e2e)
const WEB = process.env.WEB_URL || "http://localhost:5173";
const PORTAL = process.env.PORTAL_URL || "http://localhost:5174";
const API = process.env.VITE_API_URL || process.env.API_URL || "http://localhost:8080";
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 10_000,
  },
  projects: [
    // 1) Log in once as staff and save the session for admin tests.
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { baseURL: WEB } },
    {
      name: "admin",
      testMatch: /admin\/.*\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], baseURL: WEB, storageState: ".auth/admin.json" },
    },
    {
      name: "public",
      testMatch: /public\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: WEB },
    },
    {
      name: "portal",
      testMatch: /portal\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: PORTAL },
    },
  ],
  // The dev servers inherit VITE_API_URL so the browser fetches the right API.
  webServer: [
    {
      command: "npm run dev",
      cwd: "../apps/web",
      url: WEB,
      reuseExistingServer: !CI,
      timeout: 120_000,
      env: { VITE_API_URL: API },
    },
    {
      command: "npm run dev",
      cwd: "../apps/portal",
      url: PORTAL,
      reuseExistingServer: !CI,
      timeout: 120_000,
      env: { VITE_API_URL: API },
    },
  ],
});
