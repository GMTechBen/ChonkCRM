import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi } from "../helpers";

// Image upload + themed background: upload an image, set it as the display
// background via display_config, and confirm the projector renders it.
let api: APIRequestContext;
let slug: string;

// 1x1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeAll(async () => {
  api = await adminApi();
  const camp = await api.post(`${API}/campaigns`, { data: { name: "E2E Upload Campaign", goal_cents: 1000000 } });
  const campaignId = (await camp.json()).id;
  slug = `e2e-upload-${Date.now()}`;
  const mom = await api.post(`${API}/fundraising-moments`, { data: { slug, name: "Themed Gala", campaign_id: campaignId } });
  const momentId = (await mom.json()).id;

  // Upload an image (staff, multipart) and use it as the display background.
  const up = await api.post(`${API}/uploads`, {
    multipart: { file: { name: "bg.png", mimeType: "image/png", buffer: PNG } },
  });
  if (!up.ok()) throw new Error(`upload failed: ${up.status()} ${await up.text()}`);
  const { url } = await up.json();
  const absolute = url.startsWith("http") ? url : `${API}${url}`;
  await api.patch(`${API}/fundraising-moments/${momentId}`, {
    data: { display_config: { headline: "Themed Night", bg_image: absolute, accent: "#f59e0b" } },
  });
});

test.afterAll(async () => { await api.dispose(); });

test("display renders an uploaded background image", async ({ page }) => {
  await page.goto(`/live/${slug}`);
  await expect(page.getByRole("heading", { name: /Themed Night/i })).toBeVisible();
  // The root applies the uploaded blob as an inline background-image.
  await expect(page.locator('div[style*="/public/blobs/"]').first()).toBeVisible();
});
