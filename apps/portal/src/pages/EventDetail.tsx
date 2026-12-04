import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type EventItem } from "../lib/api";
import { RegFields, missingRequired, type Answers } from "../components/RegFields";
import { ArrowLeft, Calendar, MapPin, Clock, Ticket, PawPrint } from "lucide-react";

const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const firstPrice = (e: EventItem) => (e.prices && e.prices.length ? e.prices[0] : null);
const mapsUrl = (loc: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc)}`;
const fmtSession = (s: { start_at: string; end_at?: string; location?: string }) => {
  const a = new Date(s.start_at);
  const base = a.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${base}${s.location ? ` · ${s.location}` : ""}`;
};

export function EventDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["portal-events"], queryFn: () => api.events() });

  const [answers, setAnswers] = useState<Answers>({});
  const [occId, setOccId] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: (v: { id: string; priceId?: string }) =>
      api.registerForEvent(v.id, { price_id: v.priceId, occurrence_id: occId || undefined, answers }),
    onMutate: () => setErr(null),
    onSuccess: () => {
      setAnswers({}); setOccId("");
      qc.invalidateQueries({ queryKey: ["portal-events"] });
      qc.invalidateQueries({ queryKey: ["portal-registrations"] });
    },
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't register"),
  });

  const cancel = useMutation({
    mutationFn: (regId: string) => api.cancelRegistration(regId),
    onMutate: () => setErr(null),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["portal-events"] });
      qc.invalidateQueries({ queryKey: ["portal-registrations"] });
    },
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't cancel"),
  });

  const back = (
    <Link to="/events" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:underline">
      <ArrowLeft className="h-4 w-4" /> All events
    </Link>
  );

  if (data.isLoading) {
    return (
      <div className="min-h-screen">
        <div className="mx-auto max-w-3xl px-4 py-6">{back}<p className="mt-6 text-slate-500">Loading…</p></div>
      </div>
    );
  }

  const e = data.data?.events.find((x) => x.id === id);
  if (!e) {
    return (
      <div className="min-h-screen">
        <div className="mx-auto max-w-3xl px-4 py-6">
          {back}
          <div className="card mt-6 p-8 text-center text-slate-500">
            <span className="inline-flex items-center gap-1.5">We couldn't find that event. <PawPrint className="h-4 w-4" /></span>
          </div>
        </div>
      </div>
    );
  }

  const mine = data.data?.registered ?? {};
  const status = mine[e.id];
  const myReg = async () => {
    // Resolve the registration id for cancellation (not in the browse payload).
    const regs = await api.registrations();
    return regs.find((r) => r.status !== "cancelled" && r.event_id === e.id);
  };

  const d = e.start_at ? new Date(e.start_at) : null;
  const end = e.end_at ? new Date(e.end_at) : null;
  const p = firstPrice(e);
  const left = e.capacity > 0 ? Math.max(0, e.capacity - e.registered) : null;
  const full = left === 0 && !status;
  const fields = e.config?.registration_fields ?? [];
  const occ = e.occurrences ?? [];

  const onCancel = async () => {
    if (!window.confirm("Cancel your registration for this event?")) return;
    const reg = await myReg();
    if (reg) cancel.mutate(reg.id);
  };

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex items-center justify-between">
          {back}
          <Link to="/" className="text-sm font-medium text-slate-600 hover:underline">My account →</Link>
        </div>

        <div className="card p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-lg accent-soft-bg accent-text">
              {d ? (
                <>
                  <span className="text-[11px] font-semibold uppercase leading-none">{d.toLocaleString("en-US", { month: "short" })}</span>
                  <span className="text-2xl font-bold leading-tight">{d.getDate()}</span>
                </>
              ) : (
                <Calendar className="h-6 w-6" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              {e.event_type && (
                <span className="inline-flex rounded-full accent-soft-bg accent-text px-2.5 py-0.5 text-xs font-semibold capitalize">{e.event_type.replace(/_/g, " ")}</span>
              )}
              <h1 className="mt-1.5 text-2xl font-bold text-slate-900">{e.title}</h1>
              <div className="mt-2 space-y-1 text-sm text-slate-600">
                {d && (
                  <p className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-slate-400" />
                    {d.toLocaleString(undefined, { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    {end && ` – ${end.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" })}`}
                  </p>
                )}
                {e.location && (
                  <p>
                    <a href={mapsUrl(e.location)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:underline accent-text">
                      <MapPin className="h-4 w-4" /> {e.location}
                    </a>
                  </p>
                )}
                <p className="inline-flex items-center gap-1.5">
                  <Ticket className="h-4 w-4 text-slate-400" />
                  {p ? money(p.amount_cents) : "Free"}
                  {left !== null && ` · ${left > 0 ? `${left} spots left` : "Full"}`}
                </p>
              </div>
            </div>
          </div>

          {e.description && (
            <p className="mt-5 whitespace-pre-wrap border-t pt-5 text-sm leading-relaxed text-slate-700">{e.description}</p>
          )}

          {occ.length > 0 && (
            <div className="mt-5 border-t pt-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Sessions</h2>
              <ul className="space-y-1.5">
                {occ.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 text-sm text-slate-600">
                    <Calendar className="h-4 w-4 shrink-0 text-slate-400" /> {fmtSession(s)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {e.prices && e.prices.length > 0 && (
            <div className="mt-5 border-t pt-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Pricing</h2>
              <ul className="space-y-1.5">
                {e.prices.map((pr) => (
                  <li key={pr.id} className="flex items-center justify-between text-sm text-slate-600">
                    <span>{pr.label}</span>
                    <span className="font-medium text-slate-900">{money(pr.amount_cents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 border-t pt-6">
            {status ? (
              <div className="space-y-3">
                <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                  {status === "waitlisted" ? "Waitlisted" : "Registered ✓"}
                </span>
                {err && <p className="text-sm text-red-600">{err}</p>}
                <div>
                  <button
                    onClick={onCancel}
                    disabled={cancel.isPending}
                    className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {cancel.isPending ? "Cancelling…" : "Cancel registration"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {occ.length > 0 && (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Which session?</label>
                    <div className="space-y-1.5">
                      <button onClick={() => setOccId("")} className={`block w-full rounded-md border px-3 py-1.5 text-left text-sm ${occId === "" ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}>All sessions</button>
                      {occ.map((s) => (
                        <button key={s.id} onClick={() => setOccId(s.id)} className={`block w-full rounded-md border px-3 py-1.5 text-left text-sm ${occId === s.id ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}>{fmtSession(s)}</button>
                      ))}
                    </div>
                  </div>
                )}
                {fields.length > 0 && <RegFields fields={fields} answers={answers} onChange={setAnswers} />}
                {err && <p className="text-sm text-red-600">{err}</p>}
                <button
                  disabled={full || register.isPending || missingRequired(fields, answers)}
                  onClick={() => register.mutate({ id: e.id, priceId: p?.id })}
                  className="rounded-lg accent-bg px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {full ? "Full" : register.isPending ? "…" : p ? `Complete RSVP · ${money(p.amount_cents)}` : "Complete RSVP"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
