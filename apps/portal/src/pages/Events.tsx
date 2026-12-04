import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, money as fmtMoney, type EventItem, type Registration } from "../lib/api";
import { eventTypeLabel, typeColor, eventDays } from "../lib/events";
import { PawPrint, Calendar, List as ListIcon, ChevronLeft, ChevronRight, Ticket, User, Search, X, SlidersHorizontal } from "lucide-react";

const money = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const firstPrice = (e: EventItem) => (e.prices && e.prices.length ? e.prices[0] : null);

const isFree = (e: EventItem) => !e.prices || e.prices.length === 0 || e.prices.every((p) => p.amount_cents === 0);
const isFull = (e: EventItem) => e.capacity > 0 && e.registered >= e.capacity;

type PriceMode = "all" | "free" | "paid";

interface Filters {
  type: string; // "" = all
  chapter: string; // "" = all
  search: string;
  hideFull: boolean;
  price: PriceMode;
  mine: boolean;
}

const EMPTY: Filters = { type: "", chapter: "", search: "", hideFull: false, price: "all", mine: false };

export function Events() {
  const data = useQuery({ queryKey: ["portal-events"], queryFn: () => api.events() });
  const chaptersQ = useQuery({ queryKey: ["public-chapters"], queryFn: () => api.chapters() });
  const [view, setView] = useState<"list" | "calendar">("list");
  const [filters, setFilters] = useState<Filters>(EMPTY);

  const evs = data.data?.events ?? [];
  const mine = data.data?.registered ?? {};
  const chapters = chaptersQ.data ?? [];

  // Distinct event types present, for the type filter.
  const types = useMemo(() => {
    const s = new Set<string>();
    for (const e of evs) if (e.event_type) s.add(e.event_type);
    return Array.from(s).sort();
  }, [evs]);

  const active =
    filters.type !== "" || filters.chapter !== "" || filters.search.trim() !== "" ||
    filters.hideFull || filters.price !== "all" || filters.mine;

  // Filter once; feed both list and calendar.
  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return evs.filter((e) => {
      if (filters.type && e.event_type !== filters.type) return false;
      if (filters.chapter && e.chapter_id !== filters.chapter) return false;
      if (filters.mine && !mine[e.id]) return false;
      if (filters.hideFull && isFull(e)) return false;
      if (filters.price === "free" && !isFree(e)) return false;
      if (filters.price === "paid" && isFree(e)) return false;
      if (q) {
        const hay = `${e.title} ${e.location ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evs, filters, mine]);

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

        {!data.isLoading && evs.length > 0 && (
          <FilterBar
            filters={filters}
            setFilters={setFilters}
            types={types}
            chapters={chapters}
            active={active}
            shown={filtered.length}
            total={evs.length}
          />
        )}

        {data.isLoading && <p className="mt-5 text-slate-500">Loading…</p>}
        {!data.isLoading && evs.length === 0 && (
          <div className="card mt-5 p-8 text-center text-slate-500">
            <span className="inline-flex items-center gap-1.5">No upcoming events right now — check back soon! <PawPrint className="h-4 w-4" /></span>
          </div>
        )}

        {!data.isLoading && evs.length > 0 && filtered.length === 0 && (
          <div className="card mt-5 p-8 text-center text-slate-500">
            <span className="inline-flex items-center gap-1.5">No events match your filters. <PawPrint className="h-4 w-4" /></span>
            <div className="mt-3">
              <button onClick={() => setFilters(EMPTY)} className="inline-flex items-center gap-1.5 text-sm font-medium accent-text hover:underline">
                <X className="h-4 w-4" /> Clear filters
              </button>
            </div>
          </div>
        )}

        {!data.isLoading && filtered.length > 0 && view === "list" && <EventList events={filtered} mine={mine} />}
        {!data.isLoading && filtered.length > 0 && view === "calendar" && <EventCalendar events={filtered} />}

        <MyBookings events={evs} />
      </div>
    </div>
  );
}

function FilterBar({
  filters, setFilters, types, chapters, active, shown, total,
}: {
  filters: Filters;
  setFilters: (f: Filters) => void;
  types: string[];
  chapters: { id: string; name: string }[];
  active: boolean;
  shown: number;
  total: number;
}) {
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });

  return (
    <div className="card mt-5 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Filters
        </span>
        {active && (
          <button onClick={() => setFilters(EMPTY)} className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900">
            <X className="h-3.5 w-3.5" /> Clear{shown !== total ? ` · ${shown} of ${total}` : ""}
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative min-w-[10rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
            placeholder="Search events…"
            aria-label="Search events"
            className="w-full rounded-md border border-slate-300 py-1.5 pl-8 pr-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
          />
        </div>

        {/* Event type */}
        {types.length > 0 && (
          <select
            value={filters.type}
            onChange={(e) => set({ type: e.target.value })}
            aria-label="Filter by event type"
            className="rounded-md border border-slate-300 py-1.5 pl-2.5 pr-7 text-sm text-slate-700 focus:border-slate-500 focus:outline-none"
          >
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t} value={t}>{eventTypeLabel(t)}</option>
            ))}
          </select>
        )}

        {/* Chapter */}
        {chapters.length > 0 && (
          <select
            value={filters.chapter}
            onChange={(e) => set({ chapter: e.target.value })}
            aria-label="Filter by chapter"
            className="rounded-md border border-slate-300 py-1.5 pl-2.5 pr-7 text-sm text-slate-700 focus:border-slate-500 focus:outline-none"
          >
            <option value="">All chapters</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}

        {/* Free / Paid segmented control */}
        <div className="inline-flex rounded-md border border-slate-300 p-0.5" role="group" aria-label="Filter by price">
          {(["all", "free", "paid"] as PriceMode[]).map((m) => (
            <button
              key={m}
              onClick={() => set({ price: m })}
              aria-pressed={filters.price === m}
              className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${filters.price === m ? "accent-bg text-white" : "text-slate-600"}`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Hide full */}
        <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600">
          <input type="checkbox" checked={filters.hideFull} onChange={(e) => set({ hideFull: e.target.checked })} className="h-3.5 w-3.5 accent-current" />
          Hide full
        </label>

        {/* My events */}
        <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600">
          <input type="checkbox" checked={filters.mine} onChange={(e) => set({ mine: e.target.checked })} className="h-3.5 w-3.5 accent-current" />
          My events
        </label>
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
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-semibold text-slate-900">{e.title}</h3>
                  {e.event_type && (
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${typeColor(e.event_type).chip}`}>
                      {eventTypeLabel(e.event_type)}
                    </span>
                  )}
                </div>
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

  // Bucket events by every local day they touch (multi-day events span their range).
  const byDay = new Map<string, EventItem[]>();
  for (const e of events) {
    for (const day of eventDays(e)) {
      const k = dayKey(day);
      const arr = byDay.get(k) ?? [];
      arr.push(e);
      byDay.set(k, arr);
    }
  }

  // Legend: distinct types present in the (filtered) events, in stable order.
  const legend = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const e of events) {
      const t = e.event_type || "";
      if (!seen.has(t)) { seen.add(t); out.push(t); }
    }
    return out.sort();
  }, [events]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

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
                    title={`${e.title}${e.event_type ? ` · ${eventTypeLabel(e.event_type)}` : ""}`}
                    className={`block truncate rounded border px-1 py-0.5 text-[10px] font-medium leading-tight hover:opacity-80 ${typeColor(e.event_type).chip}`}
                  >
                    {e.title}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {legend.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-3">
          {legend.map((t) => (
            <span key={t || "untyped"} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${typeColor(t).swatch}`} aria-hidden="true" />
              {t ? eventTypeLabel(t) : "Other"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
