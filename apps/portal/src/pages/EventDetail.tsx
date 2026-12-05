import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type EventItem } from "../lib/api";
import { buildICS, googleCalendarUrl } from "../lib/events";
import { RegFields, missingRequired, type Answers } from "../components/RegFields";
import { useStripeCard, StripeCardField } from "../components/StripeCard";
import { ArrowLeft, Calendar, MapPin, Clock, Ticket, PawPrint, User, Users, UserPlus, Info, CreditCard, CalendarPlus, Download, ExternalLink, Link2, Check } from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);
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
  const family = useQuery({ queryKey: ["portal-family"], queryFn: () => api.family() });

  const [answers, setAnswers] = useState<Answers>({});
  const [occId, setOccId] = useState("");
  // "" = register myself; otherwise a family member's contact_id.
  const [attendeeId, setAttendeeId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const card = useStripeCard();

  const register = useMutation({
    mutationFn: async (v: { id: string; priceId?: string; paid: boolean }) => {
      const token = card.enabled && v.paid ? await card.tokenize() : undefined;
      return api.registerForEvent(v.id, {
        attendee_contact_id: attendeeId || undefined,
        price_id: v.priceId,
        occurrence_id: occId || undefined,
        answers,
        method: card.enabled && v.paid ? "card" : undefined,
        token,
      });
    },
    onMutate: () => setErr(null),
    onSuccess: () => {
      setAnswers({}); setOccId(""); setAttendeeId("");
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
  const paid = !!p && p.amount_cents > 0;
  const left = e.capacity > 0 ? Math.max(0, e.capacity - e.registered) : null;
  const full = left === 0 && !status;
  const fields = e.config?.registration_fields ?? [];
  const occ = e.occurrences ?? [];
  const attendeeMinor = !!attendeeId && !!(family.data ?? []).find((m) => m.contact_id === attendeeId)?.is_minor;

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

        <div className="card overflow-hidden">
          <PortalGallery images={(e.images && e.images.length ? e.images : e.image_url ? [e.image_url] : []).map(resolveImg)} alt={e.title} />
          <div className="p-6">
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

          {e.start_at && <EventActions event={e} />}

          {e.description && (
            <div className="mt-5 border-t pt-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">About this event</h2>
              <p className="whitespace-pre-wrap text-base leading-relaxed text-slate-700">{e.description}</p>
            </div>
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
              <div className="space-y-4">
                {/* Attendee picker */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Who's this for?</label>
                  <div className="space-y-1.5">
                    <button
                      onClick={() => setAttendeeId("")}
                      className={`flex w-full items-center gap-2 rounded-md border px-3 py-1.5 text-left text-sm ${attendeeId === "" ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}
                    >
                      <User className="h-4 w-4 text-slate-400" /> Myself
                    </button>
                    {(family.data ?? []).map((m) => (
                      <button
                        key={m.contact_id}
                        onClick={() => setAttendeeId(m.contact_id)}
                        className={`flex w-full items-center gap-2 rounded-md border px-3 py-1.5 text-left text-sm ${attendeeId === m.contact_id ? "border-slate-900 bg-slate-50" : "border-slate-300"}`}
                      >
                        <Users className="h-4 w-4 text-slate-400" />
                        <span className="flex-1 truncate">{m.display_name || `${m.first_name} ${m.last_name}`}</span>
                        {m.is_minor && <span className="rounded-full accent-soft-bg accent-text px-2 py-0.5 text-[11px] font-semibold">Minor</span>}
                      </button>
                    ))}
                    <Link to="/family" className="inline-flex items-center gap-1.5 px-1 pt-1 text-xs font-medium accent-text hover:underline">
                      <UserPlus className="h-3.5 w-3.5" /> Add a family member
                    </Link>
                  </div>
                  {attendeeMinor && (
                    <p className="mt-2 inline-flex items-start gap-1.5 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      You're accepting any waiver and registration terms on behalf of this minor as the signed-in member.
                    </p>
                  )}
                </div>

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

                {/* Payment */}
                {paid && card.enabled && <StripeCardField cardRef={card.ref} />}
                {paid && card.ready && !card.enabled && (
                  <p className="inline-flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                    <CreditCard className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Online payment isn't available right now, so this paid event can't be booked here. Please try again later or contact us.
                  </p>
                )}

                {err && <p className="text-sm text-red-600">{err}</p>}
                <button
                  disabled={full || register.isPending || missingRequired(fields, answers) || (paid && !card.enabled)}
                  onClick={() => register.mutate({ id: e.id, priceId: p?.id, paid })}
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
    </div>
  );
}

// PortalGallery: a large hero image + thumbnail strip; clicking a thumb swaps the
// hero. Renders nothing for 0 images, just the hero for 1. URLs are pre-resolved.
function PortalGallery({ images, alt }: { images: string[]; alt: string }) {
  const list = images.filter(Boolean);
  const [active, setActive] = useState(0);
  if (list.length === 0) return null;
  const current = list[Math.min(active, list.length - 1)];
  return (
    <div>
      <img src={current} alt={alt} className="h-48 w-full object-cover sm:h-60" />
      {list.length > 1 && (
        <div className="flex flex-wrap gap-2 border-t p-3">
          {list.map((url, i) => (
            <button key={`${url}-${i}`} type="button" onClick={() => setActive(i)}
              className={`overflow-hidden rounded-lg border transition ${i === active ? "accent-border ring-2 ring-offset-1" : "border-slate-200 hover:border-slate-400"}`}>
              <img src={url} alt="" className="h-14 w-20 object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// EventActions: add-to-calendar (.ics download + Google Calendar) and a copy-link
// share control. Generates the iCalendar in-code — no library, no backend.
function EventActions({ event }: { event: EventItem }) {
  const [copied, setCopied] = useState(false);
  const gcal = googleCalendarUrl(event);

  const downloadICS = () => {
    const ics = buildICS(event);
    if (!ics) return;
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${event.slug || event.id}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/events/${event.id}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — no-op */
    }
  };

  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50";

  return (
    <div className="mt-5 border-t pt-5">
      <div className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <CalendarPlus className="h-4 w-4 text-slate-400" /> Add to calendar
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={downloadICS} className={btn}>
          <Download className="h-4 w-4" /> Download .ics
        </button>
        {gcal && (
          <a href={gcal} target="_blank" rel="noopener noreferrer" className={btn}>
            <ExternalLink className="h-4 w-4" /> Google Calendar
          </a>
        )}
        <button onClick={copyLink} aria-live="polite" className={btn}>
          {copied ? <><Check className="h-4 w-4 text-green-600" /> Copied</> : <><Link2 className="h-4 w-4" /> Copy link</>}
        </button>
      </div>
    </div>
  );
}
