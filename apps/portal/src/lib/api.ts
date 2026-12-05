// Constituent (member) portal API client. Talks to /public/auth for login and
// /portal/* for the signed-in member's own data.
const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const TOKEN_KEY = "chonk.portal.token";
const REFRESH_KEY = "chonk.portal.refresh";

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(REFRESH_KEY); },
};
export const refreshToken = {
  get: () => localStorage.getItem(REFRESH_KEY),
  set: (t: string) => localStorage.setItem(REFRESH_KEY, t),
};

// setSession stores the access+refresh pair from a login/register/refresh response.
function setSession(r: { access_token: string; refresh_token?: string }) {
  token.set(r.access_token);
  if (r.refresh_token) refreshToken.set(r.refresh_token);
}

// tryRefresh exchanges the stored refresh token for a new session. Returns true on
// success. A module-level promise de-dupes concurrent refreshes.
let refreshing: Promise<boolean> | null = null;
function tryRefresh(): Promise<boolean> {
  if (refreshing) return refreshing;
  const rt = refreshToken.get();
  if (!rt) return Promise.resolve(false);
  refreshing = fetch(`${BASE}/public/auth/refresh`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: rt }),
  }).then(async (res) => {
    if (!res.ok) return false;
    setSession(await res.json());
    return true;
  }).catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && !path.startsWith("/public/") && !retried) {
    // Access token expired — try a one-shot refresh, then replay the request.
    if (await tryRefresh()) return request<T>(path, init, true);
    token.clear();
    if (!location.pathname.startsWith("/login")) location.href = "/login";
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
export interface GiftCard { id: string; code: string; balance_cents: number; initial_cents: number; currency: string; status: string; scope: string; expires_at?: string }
export interface CommPref { topic: string; channel: string; subscribed: boolean }
export interface RecurringPlan { id: string; amount_cents: number; currency: string; frequency: string; status: string; next_run_at?: string; processor: string }
export interface Registration { id: string; event_id?: string; contact_name?: string; registered_by?: string; status: string; amount_cents: number }
export interface FamilyMember {
  contact_id: string; first_name: string; last_name: string; display_name: string;
  birth_date?: string; is_minor: boolean; relationship: string;
}
export interface PublicConfig { turnstile_sitekey: string; stripe_publishable_key: string }
export interface EventPrice { id: string; label: string; amount_cents: number; currency: string }
export interface FormField { id: string; type: string; props?: Record<string, unknown> }
export interface Occurrence { id: string; start_at: string; end_at?: string; capacity: number; location?: string }
export interface EventItem {
  id: string; slug: string; title: string; event_type?: string; description?: string;
  status: string; capacity: number; registered: number;
  start_at?: string; end_at?: string; location?: string; image_url?: string; images?: string[]; chapter_id?: string; prices?: EventPrice[];
  config?: { registration_fields?: FormField[] } & Record<string, unknown>; occurrences?: Occurrence[];
}
export interface PortalEvents { events: EventItem[]; registered: Record<string, string> }
export interface PublicChapter { id: string; name: string; slug: string }
export interface Cert { name: string; expires_at?: string }
export interface Badge { slug: string; name: string; description?: string; icon: string; category: string; tier: string; points: number; awarded_at: string; auto: boolean }
export interface Stats {
  giving_lifetime_cents: number; giving_ytd_cents: number; gift_count: number;
  recurring_active: boolean; recurring_amount_cents?: number; next_charge_at?: string;
  volunteer_hours: number; trail_days: number; upcoming_shifts: number;
  events_attended: number; events_upcoming: number;
  membership_status?: string; membership_tier?: string; membership_renews_on?: string; days_to_expiry?: number;
  skills: string[]; certifications: Cert[];
  badges: Badge[]; points: number; level: string; next_level_points: number;
}
export interface DashboardConfig { widgets: string[]; accent: string }
export interface ProfileSettings {
  is_public: boolean; public_slug?: string; display_name?: string; bio?: string;
  show_badges: boolean; show_hours: boolean; show_chapter: boolean;
}
export interface ContentSection { key: string; label: string; description?: string; icon?: string; sort: number }
export interface ContentItem {
  id: string; slug: string; section: string; title: string; summary?: string;
  body: { markdown?: string } & Record<string, unknown>; status: string; audience: string[]; published_at?: string;
}

export const api = {
  register: async (email: string, password: string, first: string, last: string, captchaToken?: string) => {
    const r = await request<{ access_token: string; refresh_token: string }>("/public/auth/register", {
      method: "POST", body: JSON.stringify({ email, password, first_name: first, last_name: last, captcha_token: captchaToken || undefined }),
    });
    setSession(r);
    return r;
  },
  login: async (email: string, password: string, captchaToken?: string) => {
    const r = await request<{ access_token: string; refresh_token: string }>("/public/auth/login", {
      method: "POST", body: JSON.stringify({ email, password, captcha_token: captchaToken || undefined }),
    });
    setSession(r);
    return r;
  },
  me: () => request<Me>("/portal/me"),
  stats: () => request<Stats>("/portal/stats"),
  giving: () => request<Order[]>("/portal/giving"),
  memberships: () => request<Membership[]>("/portal/memberships"),
  giftCards: () => request<GiftCard[]>("/portal/gift-cards"),
  recurring: () => request<RecurringPlan[]>("/portal/recurring"),
  cancelRecurring: (id: string) => request<RecurringPlan>(`/portal/recurring/${id}/cancel`, { method: "POST" }),
  preferences: () => request<CommPref[]>("/portal/preferences"),
  setPreference: (body: { topic: string; channel: string; subscribed: boolean }) =>
    request<void>("/portal/preferences", { method: "POST", body: JSON.stringify(body) }),
  registrations: () => request<Registration[]>("/portal/registrations"),
  events: () => request<PortalEvents>("/portal/events"),
  chapters: () => request<PublicChapter[]>("/public/chapters"),
  registerForEvent: (
    id: string,
    body: { attendee_contact_id?: string; price_id?: string; occurrence_id?: string; method?: string; token?: string; answers?: Record<string, unknown> },
  ) =>
    request<Registration>(`/portal/events/${id}/register`, { method: "POST", body: JSON.stringify(body) }),
  family: () => request<FamilyMember[]>("/portal/family"),
  addFamily: (body: { first_name: string; last_name: string; birth_date?: string; is_minor?: boolean; relationship?: string }) =>
    request<FamilyMember>("/portal/family", { method: "POST", body: JSON.stringify(body) }),
  removeFamily: (contactId: string) => request<void>(`/portal/family/${contactId}`, { method: "DELETE" }),
  publicConfig: () => request<PublicConfig>("/public/config"),
  cancelRegistration: (id: string) => request<void>(`/portal/registrations/${id}`, { method: "DELETE" }),
  contentSections: () => request<ContentSection[]>("/portal/content-sections"),
  content: (section?: string) => request<ContentItem[]>(`/portal/content${section ? `?section=${encodeURIComponent(section)}` : ""}`),
  verifyEmail: (token: string) => request<{ status: string }>("/public/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) }),
  resendVerification: (email: string, captchaToken?: string) => request<{ status: string }>("/public/auth/resend-verification", { method: "POST", body: JSON.stringify({ email, captcha_token: captchaToken || undefined }) }),
  forgotPassword: (email: string, captchaToken?: string) => request<{ status: string }>("/public/auth/forgot-password", { method: "POST", body: JSON.stringify({ email, captcha_token: captchaToken || undefined }) }),
  resetPassword: (token: string, new_password: string) => request<{ status: string }>("/public/auth/reset-password", { method: "POST", body: JSON.stringify({ token, new_password }) }),
  logout: () => { const rt = refreshToken.get(); if (rt) request("/public/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: rt }) }).catch(() => {}); token.clear(); },
  dashboard: () => request<DashboardConfig>("/portal/dashboard"),
  saveDashboard: (c: DashboardConfig) => request<DashboardConfig>("/portal/dashboard", { method: "PUT", body: JSON.stringify(c) }),
  profile: () => request<ProfileSettings>("/portal/profile"),
  updateProfile: (p: ProfileSettings) => request<ProfileSettings>("/portal/profile", { method: "PUT", body: JSON.stringify(p) }),
  publicProfile: (slug: string) => request<PublicProfile>(`/public/profiles/${encodeURIComponent(slug)}`),
  leaderboard: (limit = 20) => request<LeaderRow[]>(`/public/leaderboard?limit=${limit}`),
};

export interface PublicProfile {
  display_name: string; bio?: string; accent: string; chapter?: string; level: string; points: number;
  volunteer_hours?: number; member_since?: number;
  badges: { slug: string; name: string; icon: string; tier: string }[];
}
export interface LeaderRow { slug: string; display_name: string; level: string; points: number }

export const money = (cents: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
