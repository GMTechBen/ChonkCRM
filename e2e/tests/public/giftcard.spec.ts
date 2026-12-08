import { test, expect, type APIRequestContext } from "@playwright/test";
import { API, adminApi, createProduct } from "../helpers";

// Gift-card redemption through the real checkout: issue a $25 card, buy a $20
// product applying the code, and confirm the card's balance dropped by the order
// amount (capped at the order total, per commerce.CapGiftCredit). Exercises the
// full apply → redeem → ledger path via the public /shop flow.
let api: APIRequestContext;
let productId: string;
let name: string;
let cardId: string;
let code: string;

const PRICE = 2000; // $20 product
const CARD = 2500; // $25 gift card → $5 should remain after checkout

test.beforeAll(async () => {
  api = await adminApi();
  ({ productId, name } = await createProduct(api, { priceCents: PRICE }));

  const res = await api.post(`${API}/gift-cards`, {
    data: { amount_cents: CARD, currency: "USD", scope: "any" },
  });
  if (!res.ok()) throw new Error(`issue gift card failed: ${res.status()} ${await res.text()}`);
  const gc = await res.json();
  cardId = gc.id;
  code = gc.code;
});

test.afterAll(async () => {
  if (productId) await api.delete(`${API}/products/${productId}`).catch(() => {});
  if (cardId) await api.post(`${API}/gift-cards/${cardId}/void`, { data: {} }).catch(() => {});
  await api.dispose();
});

test("gift card is redeemed at checkout and balance is debited", async ({ page }) => {
  await page.goto("/shop");

  // Open our product (unique name) and buy now → checkout.
  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
  await page.getByRole("button", { name: /^Buy now$/ }).click();

  await page.locator('input[type="email"]').fill(`e2e-giftbuyer-${Date.now()}@example.com`);
  // Physical product → shipping required.
  await page.getByLabel("Address line 1").fill("123 Main St");
  await page.getByLabel("City").fill("Portland");
  await page.getByLabel("State or region").fill("OR");
  await page.getByLabel("Postal code").fill("97201");
  // Apply the gift card; it fully covers the $20 order, so nothing is charged.
  await page.getByPlaceholder("CHONK-XXXX-XXXX-XXXX").fill(code);
  await page.getByRole("button", { name: /^Pay \$/ }).click();

  await expect(page.getByRole("heading", { name: /order confirmed/i })).toBeVisible();

  // The card should now hold CARD - PRICE (credit capped at the order total).
  const bal = await api.get(`${API}/public/gift-cards/${code}`);
  expect(bal.ok()).toBeTruthy();
  expect((await bal.json()).balance_cents).toBe(CARD - PRICE);
});
