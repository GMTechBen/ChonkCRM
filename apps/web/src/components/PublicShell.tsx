import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { PublicNav } from "./PublicNav";
import { api } from "@/lib/api";
import { initGA, gaPageView, gaEvent } from "@/lib/ga";

// Shared chrome for the public, unauthenticated Chonk pages (donate, join,
// register, shop, survey). Deliberately standalone — no admin layout/auth.
// Every public page gets the shared PublicNav at the top.
//
// This is also the ONLY place GA is loaded. Because it wraps public pages and
// nothing authenticated, analytics can never fire on the staff admin or portal.
export function PublicShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  const loc = useLocation();
  useEffect(() => {
    let cancelled = false;
    api.publicConfig()
      .then((cfg) => {
        if (cancelled) return;
        initGA(cfg.ga_measurement_id);
        gaPageView(loc.pathname);
      })
      .catch(() => { /* analytics is best-effort; never block the page */ });
    return () => { cancelled = true; };
  }, [loc.pathname]);
  return (
    <div className="min-h-screen bg-muted/30">
      <PublicNav />
      <div className={`mx-auto flex flex-col px-4 py-10 ${wide ? "max-w-3xl" : "max-w-xl"}`}>
        <div className="mb-6 flex items-center gap-2">
          <img src="/chonk-mark.svg" alt="" className="h-9 w-auto" />
          <span className="text-base font-semibold tracking-tight">Chonk Cat Collective</span>
        </div>
        <div className="rounded-xl border bg-background p-6 shadow-sm sm:p-8">{children}</div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Powered by Chonk</p>
      </div>
    </div>
  );
}

// PublicSuccess renders the shared confirmation state. Pass `event` to fire a
// GA4 conversion on mount — params must stay PII-free (value/currency/slug only).
export function PublicSuccess({ title, note, event, eventParams }: { title: string; note?: string; event?: string; eventParams?: Record<string, unknown> }) {
  useEffect(() => {
    if (event) gaEvent(event, eventParams);
    // Fire once on mount; the success screen renders after the conversion completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <CheckCircle2 className="h-12 w-12 text-emerald-500" />
      <h2 className="text-xl font-semibold">{title}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}
