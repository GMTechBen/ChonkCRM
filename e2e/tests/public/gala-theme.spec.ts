import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Display theme/branding: a custom headline set via display_config shows on the
// projector display.
let api: APIRequestContext;
let slug: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Theme Campaign", goal_cents: 1000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-theme-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, { data: { slug, name: "Plain Name", campaign_id: campaignId } });
  const momentId = (await mom.json()).id;
  await api.patch(`${API}/fundraising-moments/${momentId}`, {
    data: { display_config: { headline: "Ride For The Trails 2026", subhead: "CHONK Gala", accent: "#8b5cf6" } },
  });
});

test.afterAll(async () => { await api.dispose(); });

test("display renders the custom headline from display_config", async ({ page }) => {
  await page.goto(`/live/${slug}`);
  await expect(page.getByRole("heading", { name: /Ride For The Trails 2026/i })).toBeVisible();
  await expect(page.getByText(/CHONK Gala/)).toBeVisible();
});
