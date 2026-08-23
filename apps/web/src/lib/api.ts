// Thin API client for the OpenCRM backend. A fully typed client can be
// generated from the live OpenAPI spec via `pnpm gen:api` (openapi-typescript).
const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

const TOKEN_KEY = "opencrm.token";

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);

  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail || body.title || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export interface TokenResponse {
  access_token?: string;
  mfa_required: boolean;
  mfa_token?: string;
}

export interface Me {
  subject_id: string;
  kind: string;
  email: string;
  roles: string[];
  permissions: string[];
  chapter_scopes: string[] | null;
}

export const api = {
  login: (email: string, password: string) =>
    request<TokenResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  verifyMfa: (mfa_token: string, code: string) =>
    request<TokenResponse>("/auth/mfa/verify", {
      method: "POST",
      body: JSON.stringify({ mfa_token, code }),
    }),
  me: () => request<Me>("/me"),
  googleStartUrl: () => `${BASE}/auth/google/start`,
};
