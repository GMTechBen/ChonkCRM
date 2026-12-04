import { CheckCircle2 } from "lucide-react";
import { PublicNav } from "./PublicNav";

// Shared chrome for the public, unauthenticated Chonk pages (donate, join,
// register, shop, survey). Deliberately standalone — no admin layout/auth.
// Every public page gets the shared PublicNav at the top.
export function PublicShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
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

export function PublicSuccess({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <CheckCircle2 className="h-12 w-12 text-emerald-500" />
      <h2 className="text-xl font-semibold">{title}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}
