import { request, type APIRequestContext } from "@playwright/test";

// The API base URL. Locally the stack is on :8080; in CI (dind) it's docker:8080.
// Mirrors VITE_API_URL, which the dev servers use so the browser hits the same API.
export const API = process.env.VITE_API_URL || "http://localhost:8080";

// The seeded staff admin (created by `migrate seed`). Present in every fresh DB.
export const ADMIN = { email: "admin@opencrm.local", password: "REDACTED" };

// Log in via the REST API and return a bearer token. Used by tests that need to
// set up or tear down fixtures directly (rather than clicking through the UI), so
// they run against a fresh CI database with no demo data.
export async function adminToken(ctx?: APIRequestContext): Promise<string> {
  const api = ctx ?? (await request.newContext());
  const res = await api.post(`${API}/auth/login`, { data: ADMIN });
  if (!res.ok()) throw new Error(`admin login failed: ${res.status()} ${await res.text()}`);
  const body = await res.json();
  if (!body.access_token) throw new Error("admin login returned no access_token (MFA enabled?)");
  return body.access_token as string;
}

// A request context pre-authorized as the admin, for fixture setup/teardown.
export async function adminApi(): Promise<APIRequestContext> {
  const tok = await adminToken();
  return request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${tok}` } });
}
