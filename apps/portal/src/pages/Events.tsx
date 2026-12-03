import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type EventItem } from "../lib/api";
import { RegFields, missingRequired, type Answers } from "../components/RegFields";
import { PawPrint, Calendar } from "lucide-react";

const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const firstPrice = (e: EventItem) => (e.prices && e.prices.length ? e.prices[0] : null);
const fmtSession = (s: { start_at: string; end_at?: string; location?: string }) => {
  const a = new Date(s.start_at);
  const base = a.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${base}${s.location ? ` · ${s.location}` : ""}`;
};

export function Events() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["portal-events"], queryFn: () => api.events() });
  const [openId, setOpenId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [occId, setOccId] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: (v: { id: string; priceId?: string }) => api.registerForEvent(v.id, { price_id: v.priceId, occurrence_id: occId || undefined, answers }),
    onMutate: () => setErr(null),
    onSuccess: () => { setOpenId(null); setAnswers({}); setOccId(""); qc.invalidateQueries({ queryKey: ["portal-events"] }); },
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't register"),
  });

  const evs = data.data?.events ?? [];
  const mine = data.data?.registered ?? {};

  const onRsvp = (e: EventItem) => {
    const fields = e.config?.registration_fields ?? [];
    const occ = e.occurrences ?? [];
    if (fields.length === 0 && occ.length === 0) {
      register.mutate({ id: e.id, priceId: firstPrice(e)?.id });
    } else {
      setErr(null); setAnswers({}); setOccId(""); setOpenId(e.id);
    }
  };

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex items-center justify-between">
          <img src="/chonk-logo.svg" alt="Chonk CRM" className="h-12" />
          <Link to="/" className="text-sm font-medium text-slate-600 hover:underline">← My account</Link>
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Upcoming events</h1>
        <p className="mt-1 inline-flex items-center gap-1.5 text-slate-500">Browse and sign up. <PawPrint className="h-4 w-4" /></p>

        <div className="mt-5 space-y-3">
          {data.isLoading && <p className="text-slate-500">Loading…</p>}
          {!data.isLoading && evs.length === 0 && <div className="card p-8 text-center text-slate-500"><span className="inline-flex items-center gap-1.5">No upcoming events right now — check back soon! <PawPrint className="h-4 w-4" /></span></div>}
          {evs.map((e) => {
            const d = e.start_at ? new Date(e.start_at) : null;
            const status = mine[e.id];
            const p = firstPrice(e);
            const left = e.capacity > 0 ? Math.max(0, e.capacity - e.registered) : null;
            const full = left === 0 && !status;
            const fields = e.config?.registration_fields ?? [];
            const occ = e.occurrences ?? [];
            const open = openId === e.id;
            return (
              <div key={e.id} className="card p-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg accent-soft-bg accent-text">
                    {d ? <><span className="text-[11px] font-semibold uppercase leading-none">{d.toLocaleString("en-US", { month: "short" })}</span><span className="text-xl font-bold leading-tight">{d.getDate()}</span></> : <Calendar className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold text-slate-900">{e.title}</h3>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {d && d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}
                      {e.location && ` · ${e.location}`}
                      {` · ${p ? money(p.amount_cents) : "Free"}`}
                      {left !== null && ` · ${left > 0 ? `${left} spots left` : "Full"}`}
                      {occ.length > 0 && ` · ${occ.length} sessions`}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {status ? (
                      <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">{status === "waitlisted" ? "Waitlisted" : "Registered ✓"}</span>
                    ) : (
                      <button disabled={full || open} onClick={() => onRsvp(e)} className="rounded-lg accent-bg px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
                        {full ? "Full" : p ? `RSVP · ${money(p.amount_cents)}` : "RSVP"}
                      </button>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="mt-4 space-y-3 border-t pt-4">
                    {occ.length > 0 && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Which session?</label>
                        <div className="space-y-1.5">
                          <button onClick={() => setOccId("")} className={`block w-full rounded-md border px-3 py-1.5 text-left text-sm ${occId === "" ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}>All sessions</button>
                          {occ.map((s) => <button key={s.id} onClick={() => setOccId(s.id)} className={`block w-full rounded-md border px-3 py-1.5 text-left text-sm ${occId === s.id ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}>{fmtSession(s)}</button>)}
                        </div>
                      </div>
                    )}
                    {fields.length > 0 && <RegFields fields={fields} answers={answers} onChange={setAnswers} />}
                    {err && <p className="text-sm text-red-600">{err}</p>}
                    <div className="flex gap-2">
                      <button disabled={register.isPending || missingRequired(fields, answers)} onClick={() => register.mutate({ id: e.id, priceId: p?.id })}
                        className="rounded-lg accent-bg px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
                        {register.isPending ? "…" : p ? `Complete RSVP · ${money(p.amount_cents)}` : "Complete RSVP"}
                      </button>
                      <button onClick={() => setOpenId(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600">Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
