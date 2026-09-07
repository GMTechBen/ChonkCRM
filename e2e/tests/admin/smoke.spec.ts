import { test, expect } from "@playwright/test";

// Authenticated smoke: the core admin pages load and render their heading without
// runtime errors. Catches build/route/render regressions across the app shell.
const pages: { path: string; heading: RegExp }[] = [
  { path: "/", heading: /dashboard/i },
  { path: "/contacts", heading: /contacts/i },
  { path: "/fundraising", heading: /fundraising/i },
  { path: "/memberships", heading: /memberships/i },
  { path: "/events", heading: /events/i },
  { path: "/store", heading: /store/i },
  { path: "/chapters", heading: /chapters/i },
  { path: "/settings", heading: /settings/i },
];

for (const p of pages) {
  test(`loads ${p.path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(p.path);
    await expect(page.getByRole("heading", { name: p.heading }).first()).toBeVisible();
    expect(errors, `runtime errors on ${p.path}: ${errors.join("; ")}`).toEqual([]);
  });
}
