import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// The live fundraising display: open the projector page for a moment, then record
// a gift via the API and confirm the screen updates in real time (SSE). Creates
// its own campaign + moment + level so it runs against a fresh DB.
let api: APIRequestContext;
let slug: string;
let momentId: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Gala Campaign", goal_cents: 5000000 } });
  const campaignId = (await camp.json()).id;

  slug = `e2e-gala-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, {
    data: { slug, name: "E2E Spring Gala", campaign_id: campaignId, match_pool_cents: 1000000, match_multiplier: 2 },
  });
  if (!mom.ok()) throw new Error(`create moment failed: ${mom.status()} ${await mom.text()}`);
  momentId = (await mom.json()).id;

  await api.post(`${API}/fundraising-moments/${momentId}/levels`, {
    data: { label: "Send a kid to camp", amount_cents: 100000, goal_qty: 10, sort: 1 },
  });
  // Seed one pledge so the display has an initial total.
  await api.post(`${API}/fundraising-moments/${momentId}/gifts`, {
    data: { email: `e2e-paddle1-${Date.now()}@example.com`, first_name: "Dana", last_name: "Rider", amount_cents: 250000 },
  });
});

test.afterAll(async () => {
  if (momentId) await api.delete(`${API}/fundraising-moments/${momentId}`).catch(() => {});
  await api.dispose();
});

test("live display shows the total and updates in real time", async ({ page }) => {
  await page.goto(`/live/${slug}`);

  // Initial state from the seeded $2,500 pledge.
  await expect(page.getByRole("heading", { name: /E2E Spring Gala/i })).toBeVisible();
  await expect(page.getByText("$2,500.00").first()).toBeVisible();
  await expect(page.getByText(/Dana Rider/).first()).toBeVisible();
  await expect(page.getByText(/matched/i).first()).toBeVisible(); // match banner (2×)
  await expect(page.getByText(/scan to give/i)).toBeVisible(); // QR-to-give panel

  // Record another gift out-of-band; the display should reflect it via SSE.
  await api.post(`${API}/fundraising-moments/${momentId}/gifts`, {
    data: { email: `e2e-paddle2-${Date.now()}@example.com`, first_name: "Sam", last_name: "Trail", amount_cents: 100000, kind: "paid", method: "card" },
  });

  // Total climbs to $3,500 and the new donor appears — without a page reload.
  await expect(page.getByText("$3,500.00").first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Sam Trail/).first()).toBeVisible();
});
