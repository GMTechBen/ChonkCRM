import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// The dedicated auction big-screen: lots with live high bids + a scan-to-bid QR.
let api: APIRequestContext;
let slug: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Board Campaign", goal_cents: 2000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-board-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, { data: { slug, name: "E2E Board Gala", campaign_id: campaignId } });
  const momentId = (await mom.json()).id;
  const item = await api.post(`${API}/fundraising-moments/${momentId}/auction-items`, {
    data: { name: "E2E Mountain Bike", category: "silent", starting_bid_cents: 20000, min_increment_cents: 1000 },
  });
  const itemId = (await item.json()).id;
  await api.post(`${API}/public/live/auction-items/${itemId}/bids`, { data: { email: `e2e-b-${Date.now()}@example.com`, amount_cents: 30000 } });
});

test.afterAll(async () => { await api.dispose(); });

test("auction board shows lots, high bids, and scan-to-bid", async ({ page }) => {
  await page.goto(`/live/${slug}/board`);
  await expect(page.getByRole("heading", { name: /E2E Board Gala/i })).toBeVisible();
  await expect(page.getByText(/E2E Mountain Bike/)).toBeVisible();
  await expect(page.getByText("$300.00")).toBeVisible(); // current high bid
  await expect(page.getByText(/scan to bid/i)).toBeVisible();
});
