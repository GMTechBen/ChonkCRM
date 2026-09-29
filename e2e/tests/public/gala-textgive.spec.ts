import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Text-to-give (inbound SMS) and paddle lookup both flow onto the live display.
let api: APIRequestContext;
let slug: string;
let momentId: string;
let keyword: string;

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Text Campaign", goal_cents: 3000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-text-${Date.now()}`;
  keyword = `E2EKW${Date.now().toString().slice(-6)}`;
  const mom = await api.post(`${API}/fundraising-moments`, {
    data: { slug, name: "E2E Text Gala", campaign_id: campaignId, text_keyword: keyword },
  });
  momentId = (await mom.json()).id;
});

test.afterAll(async () => {
  if (momentId) await api.delete(`${API}/fundraising-moments/${momentId}`).catch(() => {});
  await api.dispose();
});

test("text-to-give records a pledge that shows on the display", async ({ page, request }) => {
  await page.goto(`/live/${slug}`);
  await expect(page.getByRole("heading", { name: /E2E Text Gala/i })).toBeVisible();

  // Simulate a provider (Twilio) posting an inbound SMS "KEYWORD 60".
  const resp = await request.post(`${API}/public/sms/inbound`, {
    form: { From: `+1555${Date.now().toString().slice(-7)}`, Body: `${keyword} 60` },
  });
  expect(resp.ok()).toBeTruthy();

  // The $60 pledge appears on the display in real time.
  await expect(page.getByText("$60.00").first()).toBeVisible({ timeout: 15000 });
});

test("auctioneer records a gift by paddle number", async ({ page }) => {
  // Assign paddle #42 to a donor, then record a gift by paddle (no email needed).
  await api.post(`${API}/fundraising-moments/${momentId}/paddles`, {
    data: { paddle_number: 42, email: `e2e-paddle-${Date.now()}@example.com`, first_name: "Paddle", last_name: "Holder" },
  });
  // Lookup resolves the holder.
  const look = await api.get(`${API}/fundraising-moments/${momentId}/paddles/42`);
  expect((await look.json()).contact_name).toContain("Paddle Holder");

  await page.goto(`/live/${slug}`);
  await api.post(`${API}/fundraising-moments/${momentId}/gifts`, {
    data: { paddle_number: 42, amount_cents: 150000, kind: "paid", method: "card" },
  });
  await expect(page.getByText(/Paddle Holder/).first()).toBeVisible({ timeout: 15000 });
});
