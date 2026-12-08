import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { API, adminApi, createProduct } from "../helpers";

// Public storefront checkout via the cart → checkout flow: open the product,
// "Buy now", fill email + shipping, and complete the card payment (mock processor,
// no real charge) to reach the "Order confirmed" receipt. Creates/deletes its own
// product. Requires the API to run with PAY_ADAPTER=mock (set in CI + compose).
let api: APIRequestContext;
let productId: string;
let name: string;

test.beforeAll(async () => {
  api = await adminApi();
  ({ productId, name } = await createProduct(api, { priceCents: 2999 }));
});

test.afterAll(async () => {
  if (productId) await api.delete(`${API}/products/${productId}`).catch(() => {});
  await api.dispose();
});

// Physical products ship, so checkout requires a destination.
async function fillShipping(page: Page) {
  await page.getByLabel("Address line 1").fill("123 Main St");
  await page.getByLabel("City").fill("Portland");
  await page.getByLabel("State or region").fill("OR");
  await page.getByLabel("Postal code").fill("97201");
}

test("guest can check out from the shop", async ({ page }) => {
  await page.goto("/shop");

  // Open our product (unique name so demo products don't collide), then buy now.
  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
  await page.getByRole("button", { name: /^Buy now$/ }).click();

  await page.locator('input[type="email"]').fill(`e2e-shopper-${Date.now()}@example.com`);
  await fillShipping(page);
  await page.getByRole("button", { name: /^Pay \$/ }).click();

  await expect(page.getByRole("heading", { name: /order confirmed/i })).toBeVisible();
});
