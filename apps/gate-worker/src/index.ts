// OpenCRM content-gating Cloudflare Worker.
//
// Put this Worker in front of members-only paths on the Hugo site (via a route,
// or as Cloudflare Pages middleware). It reads the constituent's portal token
// (cookie `opencrm_portal` or Authorization: Bearer), asks the OpenCRM API which
// entitlements they hold, and either passes the request through to the origin or
// redirects to login/join.
//
// This is the ONE justified use of a Cloudflare Worker beyond DNS: it only calls
// the public entitlements API, so it stays cloud-agnostic (the API runs anywhere).

export interface Env {
  API_URL: string; // e.g. https://api.opencrm.example.org
  REQUIRED_ENTITLEMENT: string; // e.g. "member" or "member:builder"
  LOGIN_URL: string; // e.g. https://members.example.org/login
}

interface EntitlementsResponse {
  entitlements: string[];
  active: boolean;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const token = extractToken(request);
    if (!token) return redirectToLogin(env, request);

    let data: EntitlementsResponse;
    try {
      const resp = await fetch(`${env.API_URL}/portal/entitlements`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return redirectToLogin(env, request);
      data = (await resp.json()) as EntitlementsResponse;
    } catch {
      return redirectToLogin(env, request);
    }

    const required = env.REQUIRED_ENTITLEMENT || "member";
    if (data.active && data.entitlements.includes(required)) {
      // Entitled — serve the origin content unchanged.
      return fetch(request);
    }
    return redirectToLogin(env, request);
  },
};

function extractToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (auth && auth.startsWith("Bearer ")) return auth.slice(7);
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)opencrm_portal=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function redirectToLogin(env: Env, request: Request): Response {
  const to = new URL(env.LOGIN_URL);
  to.searchParams.set("return", request.url);
  return Response.redirect(to.toString(), 302);
}
