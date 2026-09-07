import { test, expect } from "@playwright/test";

const API = "http://localhost:8080";

// The core CRM journey through the real UI: create a contact, land on the
// profile, record a gift, and see it in the giving history. Cleans up the
// created contact via the API afterward.
test("create a contact and record a donation", async ({ page }) => {
  const suffix = Date.now().toString().slice(-6);
  const last = `E2E${suffix}`;

  await page.goto("/contacts");
  await page.getByRole("button", { name: /new contact/i }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Type defaults to "person" → first/last name textboxes are shown.
  await dialog.getByRole("textbox").nth(0).fill("Journey");
  await dialog.getByRole("textbox").nth(1).fill(last);
  await dialog.getByRole("button", { name: /^create$/i }).click();

  // Landed on the new contact's profile (URL: /contacts/<uuid>).
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]{36}$/);
  const contactId = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { name: new RegExp(`Journey ${last}`) })).toBeVisible();

  // Record a $25 gift in the Giving panel.
  await page.getByPlaceholder("50.00").fill("25");
  await page.getByRole("button", { name: /record gift/i }).click();

  // The gift shows up in the giving list.
  await expect(page.getByText("$25.00").first()).toBeVisible();

  // Cleanup: delete the contact via the API using the session token.
  const tok = await page.evaluate(() => localStorage.getItem("opencrm.token"));
  const resp = await page.request.delete(`${API}/contacts/${contactId}`, {
    headers: { Authorization: `Bearer ${tok}` },
  });
  expect(resp.ok()).toBeTruthy();
});
