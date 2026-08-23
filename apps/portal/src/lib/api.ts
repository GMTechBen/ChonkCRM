// Constituent (member) portal API client. Talks to /public/auth for login and
// /portal/* for the signed-in member's own data.
const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const TOKEN_KEY = "opencrm.portal.token";

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && !location.pathname.startsWith("/login")) {
    token.clear();
    location.href = "/login";
  }
  if (!res.ok) {
    let d = res.statusText;
    try { d = (await res.json()).detail || d; } catch { /* ignore */ }
    throw new Error(d);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export interface Me { contact_id: string; name: string; email: string; entitlements: string[] }
export interface Order { id: string; status: string; total_cents: number; currency: string; created_at: string }
export interface Membership { id: string; type_name: string; status: string; end_date?: string }
export interface Registration { id: string; contact_name?: string; status: string; amount_cents: number }

export const api = {
  register: (email: string, password: string, first: string, last: string) =>
    request<{ access_token: string }>("/public/auth/register", {
      method: "POST", body: JSON.stringify({ email, password, first_name: first, last_name: last }),
    }),
  login: (email: string, password: string) =>
    request<{ access_token: string }>("/public/auth/login", {
      method: "POST", body: JSON.stringify({ email, password }),
    }),
  me: () => request<Me>("/portal/me"),
  giving: () => request<Order[]>("/portal/giving"),
  memberships: () => request<Membership[]>("/portal/memberships"),
  registrations: () => request<Registration[]>("/portal/registrations"),
};

export const money = (cents: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
