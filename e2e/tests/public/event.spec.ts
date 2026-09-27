import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Public event registration: land on /e/:slug for a free, active event, enter an
// email, and reach the "registered" confirmation. Creates and deletes its own
// event so it runs against a fresh DB.
let api: APIRequestContext;
let eventId: string;
let slug: string;

test.beforeAll(async () => {
  api = await adminApi();
  slug = `e2e-event-${Date.now()}`;
  const res = await api.post(`${API}/events`, {
    data: {
      slug,
      title: "E2E Trail Work Day",
      status: "active",
      capacity: 50,
      has_waitlist: true,
      start_at: new Date(Date.now() + 7 * 86400000).toISOString(), // a week out
    },
  });
  if (!res.ok()) throw new Error(`create event failed: ${res.status()} ${await res.text()}`);
  eventId = (await res.json()).id;
});

test.afterAll(async () => {
  if (eventId) await api.delete(`${API}/events/${eventId}`).catch(() => {});
  await api.dispose();
});

test("guest can register for an event", async ({ page }) => {
  await page.goto(`/e/${slug}`);

  await expect(page.getByRole("heading", { name: /E2E Trail Work Day/i })).toBeVisible();

  // Free event → no ticket picker; email is all that's required.
  await page.locator('input[type="email"]').fill(`e2e-attendee-${Date.now()}@example.com`);
  await page.getByRole("button", { name: /^Register$/i }).click();

  await expect(page.getByRole("heading", { name: /registered/i })).toBeVisible();
});
