import { test, expect } from "@playwright/test";

// A constituent registers through the portal UI and lands on their account
// dashboard (auto-login on register). Exercises the separate portal identity +
// the member-facing shell.
test("constituent can register and reach their account", async ({ page }) => {
  const email = `e2e-member-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: /need an account\?\s*register/i }).click();

  await page.getByLabel("First").fill("E2E");
  await page.getByLabel("Last").fill("Member");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("memberpass123");
  await page.getByRole("button", { name: /create account/i }).click();

  // Auto-logged-in → account dashboard greets the new member.
  await expect(page.getByText(/welcome back/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /E2E Member/i })).toBeVisible();
});
