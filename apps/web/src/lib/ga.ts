// Google Analytics (GA4) loader — used ONLY on the public, unauthenticated pages
// (via PublicShell). It is deliberately never imported by the authenticated admin
// shell, so no staff/PII page is ever tracked. The measurement ID comes from
// /public/config (org_settings.ga_measurement_id); empty = analytics disabled.

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let loadedId: string | null = null;

// initGA injects the gtag script + base config exactly once. Safe to call on
// every public page mount; subsequent calls are no-ops. A falsy id disables GA.
export function initGA(measurementId?: string | null): void {
  if (!measurementId || loadedId) return;
  loadedId = measurementId;

  window.dataLayer = window.dataLayer || [];
  // Standard GA4 shim — matches Google's snippet so `gtag` is callable immediately.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  // anonymize_ip + manual page_view: we send page_views ourselves on route change
  // so the SPA is tracked correctly without leaking anything beyond the path.
  window.gtag("config", measurementId, { anonymize_ip: true, send_page_view: false });

  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(s);
}

// gaPageView records a SPA navigation. No-op until initGA has run.
export function gaPageView(path: string): void {
  if (!loadedId || !window.gtag) return;
  window.gtag("event", "page_view", { page_path: path, page_location: window.location.href });
}

// gaEvent fires a conversion/interaction event. Keep params PII-free (amounts,
// slugs, counts — never names/emails). No-op until initGA has run.
export function gaEvent(name: string, params?: Record<string, unknown>): void {
  if (!loadedId || !window.gtag) return;
  window.gtag("event", name, params ?? {});
}
