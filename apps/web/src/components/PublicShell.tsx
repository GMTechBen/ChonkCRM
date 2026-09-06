import { Mountain, CheckCircle2 } from "lucide-react";

// Shared chrome for the public, unauthenticated Chonk pages (donate, join,
// register, shop, survey). Deliberately standalone — no admin layout/auth.
export function PublicShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-muted/30">
      <div className={`mx-auto flex flex-col px-4 py-10 ${wide ? "max-w-3xl" : "max-w-xl"}`}>
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Mountain className="h-5 w-5" />
          </div>
          <span className="text-base font-semibold tracking-tight">Chonk Cat Collective</span>
        </div>
        <div className="rounded-xl border bg-background p-6 shadow-sm sm:p-8">{children}</div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Powered by OpenCRM</p>
      </div>
    </div>
  );
}

export function PublicSuccess({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <CheckCircle2 className="h-12 w-12 text-emerald-500" />
      <h2 className="text-xl font-semibold">{title}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}
