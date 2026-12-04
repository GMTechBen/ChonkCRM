import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, money as fmtMoney, type EventItem, type Registration } from "../lib/api";
import { PawPrint, Calendar, List as ListIcon, ChevronLeft, ChevronRight, Ticket, User } from "lucide-react";

const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const firstPrice = (e: EventItem) => (e.prices && e.prices.length ? e.prices[0] : null);

export function Events() {
  const data = useQuery({ queryKey: ["portal-events"], queryFn: () => api.events() });
  const [view, setView] = useState<"list" | "calendar">("list");

  const evs = data.data?.events ?? [];
  const mine = data.data?.registered ?? {};

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex items-center justify-between">
          <img src="/chonk-logo.svg" alt="Chonk CRM" className="h-12" />
          <Link to="/" className="text-sm font-medium text-slate-600 hover:underline">← My account</Link>
        </div>

        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Upcoming events</h1>
            <p className="mt-1 inline-flex items-center gap-1.5 text-slate-500">Browse and sign up. <PawPrint className="h-4 w-4" /></p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5">
            <button
              onClick={() => setView("list")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${view === "list" ? "accent-bg text-white" : "text-slate-600"}`}
            >
              <ListIcon className="h-4 w-4" /> List
            </button>
            <button
              onClick={() => setView("calendar")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${view === "calendar" ? "accent-bg text-white" : "text-slate-600"}`}
            >
              <Calendar className="h-4 w-4" /> Calendar
            </button>
          </div>
        </div>

        {data.isLoading && <p className="mt-5 text-slate-500">Loading…</p>}
        {!data.isLoading && evs.length === 0 && (
          <div className="card mt-5 p-8 text-center text-slate-500">
            <span className="inline-flex items-center gap-1.5">No upcoming events right now — check back soon! <PawPrint className="h-4 w-4" /></span>
          </div>
        )}

        {!data.isLoading && evs.length > 0 && view === "list" && <EventList events={evs} mine={mine} />}
        {!data.isLoading && evs.length > 0 && view === "calendar" && <EventCalendar events={evs} />}

        <MyBookings events={evs} />
      </div>
    </div>
  );
}

// MyBookings lists the member's registrations — now including family bookings
// returned by /portal/registrations — each labelled with the attendee name so a
// parent can tell which booking is whose.
function MyBookings({ events }: { events: EventItem[] }) {
  const q = useQuery({ queryKey: ["portal-registrations"], queryFn: () => api.registrations() });
  const titleFor = (eventId?: string) => events.find((e) => e.id === eventId)?.title;
  const regs = (q.data ?? []).filter((r: Registration) => r.status !== "cancelled");
  if (regs.length === 0) return null;
  return (
    <div className="card mt-6 p-5">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><Ticket className="h-5 w-5" /> My registrations</h2>
      <p className="mt-1 text-xs text-slate-400">Your bookings and your family's, in one place.</p>
      <ul className="mt-3 space-y-2">
        {regs.map((r) => {
          const linkable = !!r.event_id;
          const body = (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">{titleFor(r.event_id) ?? "Event"}</p>
                <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <User className="h-3.5 w-3.5 text-slate-400" /> {r.contact_name || "You"}
                  {r.amount_cents > 0 && <span>· {fmtMoney(r.amount_cents)}</span>}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${r.status === "waitlisted" ? "bg-amber-100 text-amber-700" : "bg-green-100 text-green-700"}`}>
                {r.status === "waitlisted" ? "Waitlisted" : "Registered"}
              </span>
            </div>
          );
          return (
            <li key={r.id}>
              {linkable ? (
                <Link to={`/events/${r.event_id}`} className="block rounded-lg border border-slate-200 px-3 py-2.5 transition hover:border-slate-400">{body}</Link>
              ) : (
                <div className="rounded-lg border border-slate-200 px-3 py-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function EventList({ events, mine }: { events: EventItem[]; mine: Record<string, string> }) {
  return (
    <div className="mt-5 space-y-3">
      {events.map((e) => {
        const d = e.start_at ? new Date(e.start_at) : null;
        const status = mine[e.id];
        const p = firstPrice(e);
        const left = e.capacity > 0 ? Math.max(0, e.capacity - e.registered) : null;
        const occ = e.occurrences ?? [];
        return (
          <Link key={e.id} to={`/events/${e.id}`} className="card block p-4 transition hover:shadow-md">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg accent-soft-bg accent-text">
                {d ? (
                  <>
                    <span className="text-[11px] font-semibold uppercase leading-none">{d.toLocaleString("en-US", { month: "short" })}</span>
                    <span className="text-xl font-bold leading-tight">{d.getDate()}</span>
                  </>
                ) : (
                  <Calendar className="h-5 w-5" />
                )}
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
                  <span className="inline-flex rounded-lg accent-bg px-4 py-2 text-sm font-semibold text-white">View</span>
                )}
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayKey = (dt: Date) => `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;

function EventCalendar({ events }: { events: EventItem[] }) {
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));

  // Bucket events by local day of their start_at.
  const byDay = new Map<string, EventItem[]>();
  for (const e of events) {
    if (!e.start_at) continue;
    const k = dayKey(new Date(e.start_at));
    const arr = byDay.get(k) ?? [];
    arr.push(e);
    byDay.set(k, arr);
  }

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Build a flat list of cells: leading blanks + each day.
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const monthLabel = cursor.toLocaleString(undefined, { month: "long", year: "numeric" });
  const go = (delta: number) => setCursor(new Date(year, month + delta, 1));

  return (
    <div className="card mt-5 p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between">
        <button onClick={() => go(-1)} aria-label="Previous month" className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <h2 className="text-sm font-semibold text-slate-900">{monthLabel}</h2>
        <button onClick={() => go(1)} aria-label="Next month" className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {DOW.map((d) => <div key={d} className="py-1">{d}</div>)}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (day === null) return <div key={i} className="min-h-14 rounded-md" />;
          const cellDate = new Date(year, month, day);
          const isToday = dayKey(cellDate) === dayKey(today);
          const dayEvents = byDay.get(dayKey(cellDate)) ?? [];
          return (
            <div key={i} className={`min-h-14 rounded-md border p-1 ${isToday ? "border-slate-900" : "border-slate-200"}`}>
              <div className={`text-right text-[11px] ${isToday ? "font-bold text-slate-900" : "text-slate-400"}`}>{day}</div>
              <div className="mt-0.5 space-y-0.5">
                {dayEvents.map((e) => (
                  <Link
                    key={e.id}
                    to={`/events/${e.id}`}
                    title={e.title}
                    className="block truncate rounded accent-soft-bg accent-text px-1 py-0.5 text-[10px] font-medium leading-tight hover:opacity-80"
                  >
                    {e.title}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
