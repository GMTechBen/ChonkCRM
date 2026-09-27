import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// The QR-to-give path + anonymity: a guest gives anonymously through the mobile
// page, and the gala display shows the gift as "Anonymous" (not their name).
let api: APIRequestContext;
let slug: string;
let momentId: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Give Campaign", goal_cents: 2000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-give-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, {
    data: { slug, name: "E2E Give Gala", campaign_id: campaignId },
  });
  momentId = (await mom.json()).id;
});

test.afterAll(async () => {
  if (momentId) await api.delete(`${API}/fundraising-moments/${momentId}`).catch(() => {});
  await api.dispose();
});

test("guest gives anonymously from the mobile page and shows as Anonymous", async ({ page, context }) => {
  // Give via the QR-target mobile page, anonymously.
  await page.goto(`/live/${slug}/give`);
  await expect(page.getByRole("heading", { name: /E2E Give Gala/i })).toBeVisible();
  await page.locator('input[placeholder="Other amount"]').fill("75");
  await page.locator('input[type="email"]').fill(`e2e-anon-${Date.now()}@example.com`);
  await page.getByText(/give anonymously/i).click();
  await page.getByRole("button", { name: /^Give \$/ }).click();
  await expect(page.getByText(/thank you for your gift/i)).toBeVisible();

  // The display shows the gift as Anonymous, and the $75 total.
  const display = await context.newPage();
  await display.goto(`/live/${slug}`);
  await expect(display.getByText(/Anonymous/).first()).toBeVisible({ timeout: 15000 });
  await expect(display.getByText("$75.00").first()).toBeVisible();
});
