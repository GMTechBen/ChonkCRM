// Per-org public-site configuration, resolved at build time from VITE_ env vars.
// This is the toggle that lets one codebase serve two shapes of public site:
//
//   standalone (Model A, default) — this app IS the whole public website:
//     it shows its own `/home` landing and a full nav (Home/Events/Shop/Join/…).
//
//   companion  (Model B)          — a separate marketing site (e.g. a Hugo site on
//     Cloudflare Pages) is the front door / home; this app only serves the dynamic
//     transactional pages (events, shop, donate, join, checkout, content). The nav
//     drops its own "Home" and the logo links back to the marketing site.
//
// The member "Log in / My Account" link points at the portal (VITE_PORTAL_URL) in
// BOTH models. See deploy/PUBLIC_SITE.md for the full architecture + setup.
const raw = (import.meta.env.VITE_PUBLIC_SITE as string | undefined)?.toLowerCase();
const mode = raw === "companion" ? "companion" : "standalone";

export const publicSite = {
  /** "standalone" | "companion" */
  mode,
  /** this app is the whole public site (own home + full nav) */
  standalone: mode === "standalone",
  /** a separate marketing site owns the home; this app is transactional-only */
  companion: mode === "companion",
  /** external marketing/front-door site URL (companion mode): logo links here */
  marketingUrl: (import.meta.env.VITE_MARKETING_URL as string | undefined) || "",
  /** member portal URL for the "Log in / My Account" link (both models) */
  portalUrl: (import.meta.env.VITE_PORTAL_URL as string | undefined) || "",
} as const;
