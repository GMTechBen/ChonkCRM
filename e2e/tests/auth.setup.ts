import { test as setup, expect } from "@playwright/test";

const AUTH_FILE = ".auth/admin.json";

// Logs in through the real login form once and persists the session so admin
// specs start authenticated.
setup("authenticate as staff admin", async ({ page }) => {
  await page.goto("/login");
  // Fields are pre-filled with the seed admin; set them explicitly to be robust.
  await page.locator('input[type="email"]').fill("admin@opencrm.local");
  await page.locator('input[type="password"]').fill("REDACTED");
  await page.getByRole("button", { name: /sign in/i }).click();

  // Landing on the dashboard (route "/") means auth succeeded.
  await expect(page).toHaveURL(/localhost:5173\/?$/, { timeout: 15_000 });
  await page.context().storageState({ path: AUTH_FILE });
});
