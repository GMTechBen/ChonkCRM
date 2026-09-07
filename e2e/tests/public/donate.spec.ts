import { test, expect } from "@playwright/test";

// The public (anonymous) donation flow: land on an embeddable donation page,
// pick the default amount, enter an email, and complete the gift.
test("guest can complete a donation", async ({ page }) => {
  await page.goto("/give/general-donation-1");

  // The page renders its amount picker.
  await expect(page.getByText(/choose an amount/i)).toBeVisible();

  // A default preset ($50) is preselected; just supply an email and give.
  await page.locator('input[type="email"]').fill(`e2e-donor-${Date.now()}@example.com`);
  await page.getByRole("button", { name: /^donate\s+\$/i }).click();

  await expect(page.getByText(/thank you for your gift/i)).toBeVisible();
});
