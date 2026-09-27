import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi, createProduct } from "../helpers";

// Public storefront checkout: browse /shop, select the product, enter an email,
// and complete the (mock) purchase. Creates and deletes its own product.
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

test("guest can check out from the shop", async ({ page }) => {
  await page.goto("/shop");

  // Select our product (scoped by its unique name so demo products don't collide).
  const card = page.locator("div.rounded-xl.border.p-4").filter({ hasText: name });
  await card.getByRole("button", { name: /^Buy$/ }).click();

  // Checkout panel appears; email is the only required field.
  await page.locator('input[type="email"]').fill(`e2e-shopper-${Date.now()}@example.com`);
  await page.getByRole("button", { name: /Buy for \$/ }).click();

  await expect(page.getByRole("heading", { name: /order placed/i })).toBeVisible();
});
