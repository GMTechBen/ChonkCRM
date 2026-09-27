import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Public membership signup: pick a tier on /join, enter an email, and land on
// the welcome screen. Creates its own (uniquely named) tier so it runs against a
// fresh DB and the tier button is unambiguous among any demo tiers.
let api: APIRequestContext;
let typeId: string;
let tierName: string;

test.beforeAll(async () => {
  api = await adminApi();
  tierName = `E2E Tier ${Date.now()}`;
  const res = await api.post(`${API}/membership-types`, {
    data: {
      name: tierName,
      tier: "e2e",
      price_cents: 2500,
      duration_unit: "year",
      auto_renew_default: false,
      grace_days: 30,
    },
  });
  if (!res.ok()) throw new Error(`create membership type failed: ${res.status()} ${await res.text()}`);
  typeId = (await res.json()).id;
});

test.afterAll(async () => {
  // No DELETE for membership types — deactivate so it drops off /join (best-effort).
  if (typeId) await api.patch(`${API}/membership-types/${typeId}`, { data: { name: tierName, is_active: false } }).catch(() => {});
  await api.dispose();
});

test("guest can join a membership", async ({ page }) => {
  await page.goto("/join");

  // Select our tier (name carries a timestamp → unique).
  await page.getByRole("button", { name: new RegExp(tierName) }).click();

  await page.locator('input[type="email"]').fill(`e2e-member-${Date.now()}@example.com`);
  await page.getByRole("button", { name: /^Join as/i }).click();

  await expect(page.getByRole("heading", { name: /welcome to chonk/i })).toBeVisible();
});
