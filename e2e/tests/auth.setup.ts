import { test as setup, expect } from "@playwright/test";
import { ADMIN } from "./helpers";

const AUTH_FILE = ".auth/admin.json";

// Logs in through the real login form once and persists the session so admin
// specs start authenticated.
setup("authenticate as staff admin", async ({ page, baseURL }) => {
  await page.goto("/login");
  // Fields are pre-filled with the seed admin; set them explicitly to be robust.
  await page.locator('input[type="email"]').fill(ADMIN.email);
  await page.locator('input[type="password"]').fill(ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();

  // Leaving /login for the app root means auth succeeded (baseURL-agnostic).
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`^${baseURL}/?$`), { timeout: 15_000 });
  await page.context().storageState({ path: AUTH_FILE });
});
