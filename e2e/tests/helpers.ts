import { request, type APIRequestContext } from "@playwright/test";

// The API base URL. Locally the stack is on :8080; in CI (dind) it's docker:8080.
// Mirrors VITE_API_URL, which the dev servers use so the browser hits the same API.
export const API = process.env.VITE_API_URL || "http://localhost:8080";

// The seeded staff admin (created by `migrate seed`). Present in every fresh DB.
export const ADMIN = { email: "admin@chonk.local", password: "e2e-local-pw" };

// Log in via the REST API and return a bearer token. Used by tests that need to
// set up or tear down fixtures directly (rather than clicking through the UI), so
// they run against a fresh CI database with no demo data.
//
// The token is memoized for the whole run: staff login is throttled to 8 attempts
// per 15 min per email (platform hardening), and the suite has well over a dozen
// fixture-setup specs that would otherwise each re-login as the same admin and
// trip the throttle (429). With `workers: 1`, one cached login serves them all.
let cachedAdminToken: string | null = null;
export async function adminToken(ctx?: APIRequestContext): Promise<string> {
  if (cachedAdminToken) return cachedAdminToken;
  const api = ctx ?? (await request.newContext());
  const res = await api.post(`${API}/auth/login`, { data: ADMIN });
  if (!res.ok()) throw new Error(`admin login failed: ${res.status()} ${await res.text()}`);
  const body = await res.json();
  if (!body.access_token) throw new Error("admin login returned no access_token (MFA enabled?)");
  cachedAdminToken = body.access_token as string;
  return cachedAdminToken;
}

// A request context pre-authorized as the admin, for fixture setup/teardown.
export async function adminApi(): Promise<APIRequestContext> {
  const tok = await adminToken();
  return request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${tok}` } });
}

// Create an active, in-stock product with a single variant and return its ids +
// unique name. Used by the store checkout and gift-card redemption journeys so
// each runs against a fresh DB. Delete the product in afterAll to clean up.
export async function createProduct(
  api: APIRequestContext,
  opts: { priceCents: number; onHand?: number },
): Promise<{ productId: string; variantId: string; name: string }> {
  const name = `E2E Product ${Date.now()}`;
  const pRes = await api.post(`${API}/products`, {
    data: { slug: `e2e-product-${Date.now()}`, name, kind: "physical" },
  });
  if (!pRes.ok()) throw new Error(`create product failed: ${pRes.status()} ${await pRes.text()}`);
  const productId = (await pRes.json()).id;

  const vRes = await api.post(`${API}/products/${productId}/variants`, {
    data: { name: "Default", price_cents: opts.priceCents, on_hand: opts.onHand ?? 10 },
  });
  if (!vRes.ok()) throw new Error(`add variant failed: ${vRes.status()} ${await vRes.text()}`);
  const variantId = (await vRes.json()).id;

  // Products are created inactive-by-default on PATCH; ensure it's live in the shop.
  await api.patch(`${API}/products/${productId}`, { data: { name, is_active: true } });
  return { productId, variantId, name };
}
