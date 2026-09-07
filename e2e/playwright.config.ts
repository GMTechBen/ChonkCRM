import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the real apps in a browser against the running stack
// (API on :8080 must be up — `make up`). Playwright auto-starts the admin (5173)
// and portal (5174) dev servers, reusing them if already running.
//
// Run: cd e2e && npm test   (or: make test-e2e)
const WEB = "http://localhost:5173";
const PORTAL = "http://localhost:5174";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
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
  webServer: [
    { command: "npm run dev", cwd: "../apps/web", url: WEB, reuseExistingServer: true, timeout: 120_000 },
    { command: "npm run dev", cwd: "../apps/portal", url: PORTAL, reuseExistingServer: true, timeout: 120_000 },
  ],
});
