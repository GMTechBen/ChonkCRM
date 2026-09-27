import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// The public (anonymous) donation flow: land on an embeddable donation page,
// pick the default amount, enter an email, and complete the gift.
//
// Creates its own donation page via the API so it runs against a fresh database
// (CI) with no demo data, then removes it afterward.
let api: APIRequestContext;
let slug: string;
let pageId: string;

test.beforeAll(async () => {
  api = await adminApi();
  slug = `e2e-appeal-${Date.now()}`;
  const res = await api.post(`${API}/donation-pages`, {
    data: { slug, title: "E2E Test Appeal", allow_recurring: false },
  });
  if (!res.ok()) throw new Error(`create donation page failed: ${res.status()} ${await res.text()}`);
  pageId = (await res.json()).id;
});

test.afterAll(async () => {
  if (pageId) await api.delete(`${API}/donation-pages/${pageId}`);
  await api.dispose();
});

test("guest can complete a donation", async ({ page }) => {
  await page.goto(`/give/${slug}`);

  // The page renders its amount picker.
  await expect(page.getByText(/choose an amount/i)).toBeVisible();

  // A default preset is preselected; just supply an email and give.
  await page.locator('input[type="email"]').fill(`e2e-donor-${Date.now()}@example.com`);
  await page.getByRole("button", { name: /^donate\s+\$/i }).click();

  await expect(page.getByText(/thank you for your gift/i)).toBeVisible();
});
