import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Public silent-auction bidding: place a bid and become high bidder, then get
// outbid (by an API bid) and see the page reflect it via polling.
let api: APIRequestContext;
let slug: string;
let itemId: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Auction Campaign", goal_cents: 3000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-auction-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, { data: { slug, name: "E2E Auction Gala", campaign_id: campaignId } });
  const momentId = (await mom.json()).id;
  const item = await api.post(`${API}/fundraising-moments/${momentId}/auction-items`, {
    data: { name: "E2E Signed Jersey", category: "silent", starting_bid_cents: 5000, min_increment_cents: 1000 },
  });
  if (!item.ok()) throw new Error(`create item failed: ${item.status()} ${await item.text()}`);
  itemId = (await item.json()).id;
});

test.afterAll(async () => {
  await api.delete(`${API}/auction-items/${itemId}`).catch(() => {});
  await api.dispose();
});

test("guest bids, leads, then is outbid", async ({ page }) => {
  await page.goto(`/live/${slug}/auction`);
  await expect(page.getByText(/E2E Signed Jersey/)).toBeVisible();

  await page.locator('input[type="email"]').fill(`e2e-bidder-${Date.now()}@example.com`);
  await page.getByRole("spinbutton").fill("60");
  await page.getByRole("button", { name: /^Bid$/ }).click();

  await expect(page.getByText(/high bidder/i)).toBeVisible({ timeout: 10000 });

  // Someone else bids higher via the API; the page polls and shows "outbid".
  const resp = await api.post(`${API}/public/live/auction-items/${itemId}/bids`, {
    data: { email: `e2e-rival-${Date.now()}@example.com`, first_name: "Rival", amount_cents: 8000 },
  });
  expect(resp.ok()).toBeTruthy();

  // Match the status line ("You've been outbid — bid again!"), not the always-present
  // helper text ("We'll text you if you're outbid.") — /outbid/i matches both.
  await expect(page.getByText(/been outbid/i)).toBeVisible({ timeout: 15000 });
});
