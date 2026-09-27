import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Admin journey builder: open a journey and add a step through the UI (the
// click-based "Add step" menu, not drag-drop), confirming the builder wires up to
// the API. The journey is created/removed via the API so the test is hermetic.
let api: APIRequestContext;
let journeyId: string;
let journeyName: string;

test.beforeAll(async () => {
  api = await adminApi();
  journeyName = `E2E Journey ${Date.now()}`;
  const res = await api.post(`${API}/journeys`, {
    data: { name: journeyName, trigger_event: "contact.created" },
  });
  if (!res.ok()) throw new Error(`create journey failed: ${res.status()} ${await res.text()}`);
  journeyId = (await res.json()).id;
});

test.afterAll(async () => {
  if (journeyId) await api.delete(`${API}/journeys/${journeyId}`).catch(() => {});
  await api.dispose();
});

test("admin can add a step in the journey builder", async ({ page }) => {
  await page.goto(`/journeys/${journeyId}`);

  await expect(page.getByRole("heading", { name: new RegExp(journeyName) })).toBeVisible();

  // Add a "Wait" step via the click-driven menu.
  await page.getByRole("button", { name: /add step/i }).click();
  await page.getByRole("menuitem", { name: /^Wait$/ }).click();

  // The new step renders in the flow as "1. Wait".
  await expect(page.getByText(/^1\.\s*Wait$/)).toBeVisible();
});
