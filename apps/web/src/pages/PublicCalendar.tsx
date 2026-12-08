import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Calendar as CalendarIcon,
  HeartHandshake,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api, type EventItem, type Tag, type VolunteerOpportunity } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { PublicNav } from "@/components/PublicNav";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Date helpers (local-time, zero external deps — mirrors PublicEvents' grid)
// ---------------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const atMidnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// Expand a (possibly multi-day) span into every calendar day it covers, so an
// event that runs Fri–Sun shows a chip on Fri, Sat and Sun. Caps at ~90 days to
// guard against bad data.
function spanDays(start: Date, end?: Date): Date[] {
  const first = atMidnight(start);
  const last = end ? atMidnight(end) : first;
  if (last < first) return [first];
  const out: Date[] = [];
  const cur = new Date(first);
  for (let i = 0; i < 90 && cur <= last; i++) {
    out.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Colors — events get a per-type hue; volunteering gets one distinct emerald.
// Tailwind-safe static class strings (no runtime interpolation).
// ---------------------------------------------------------------------------
type Palette = { chip: string; dot: string };
const EVENT_PALETTES: Record<string, Palette> = {
  adoption: { chip: "bg-rose-100 text-rose-700 hover:bg-rose-200", dot: "bg-rose-500" },
  clinic: { chip: "bg-sky-100 text-sky-700 hover:bg-sky-200", dot: "bg-sky-500" },
  social: { chip: "bg-amber-100 text-amber-700 hover:bg-amber-200", dot: "bg-amber-500" },
  fundraiser: { chip: "bg-violet-100 text-violet-700 hover:bg-violet-200", dot: "bg-violet-500" },
  class: { chip: "bg-indigo-100 text-indigo-700 hover:bg-indigo-200", dot: "bg-indigo-500" },
  camp: { chip: "bg-orange-100 text-orange-700 hover:bg-orange-200", dot: "bg-orange-500" },
};
const EVENT_DEFAULT: Palette = {
  chip: "bg-primary/10 text-primary hover:bg-primary/20",
  dot: "bg-primary",
};
const VOLUNTEER_PALETTE: Palette = {
  chip: "bg-emerald-100 text-emerald-700 hover:bg-emerald-200",
  dot: "bg-emerald-500",
};

const eventPalette = (type?: string) =>
  (type && EVENT_PALETTES[type.toLowerCase()]) || EVENT_DEFAULT;

// ---------------------------------------------------------------------------
// Normalized calendar item
// ---------------------------------------------------------------------------
type Kind = "event" | "volunteer";
interface CalendarItem {
  id: string;
  title: string;
  start: Date;
  end?: Date;
  kind: Kind;
  url: string;
  palette: Palette;
  time?: string;
}

const timeLabel = (d: Date) =>
  d.toLocaleString("en-US", { hour: "numeric", minute: "2-digit" });

// Each event → one item per covered day (multi-day span expansion).
function eventItems(events: EventItem[]): CalendarItem[] {
  const out: CalendarItem[] = [];
  for (const e of events) {
    if (!e.start_at) continue;
    const start = new Date(e.start_at);
    const end = e.end_at ? new Date(e.end_at) : undefined;
    const palette = eventPalette(e.event_type);
    for (const d of spanDays(start, end)) {
      out.push({
        id: `event-${e.id}-${dayKey(d)}`,
        title: e.title,
        start: d,
        end,
        kind: "event",
        url: `/e/${e.slug}`,
        palette,
        time: timeLabel(start),
      });
    }
  }
  return out;
}

// Each volunteer shift → one item on the shift's start day. Opportunities have
// no public slug, so every volunteer item links to the /volunteer signup page.
function volunteerItems(opps: VolunteerOpportunity[]): CalendarItem[] {
  const out: CalendarItem[] = [];
  for (const o of opps) {
    for (const s of o.shifts ?? []) {
      if (!s.start_at) continue;
      const start = new Date(s.start_at);
      out.push({
        id: `vol-${s.id}`,
        title: o.title,
        start,
        end: s.end_at ? new Date(s.end_at) : undefined,
        kind: "volunteer",
        url: "/volunteer",
        palette: VOLUNTEER_PALETTE,
        time: timeLabel(start),
      });
    }
  }
  return out;
}

type Filter = "all" | "event" | "volunteer";
const MAX_CHIPS = 3;

export function PublicCalendar() {
  const [month, setMonth] = useState(() => ym(new Date()));
  const [filter, setFilter] = useState<Filter>("all");
  const [tagIds, setTagIds] = useState<string[]>([]);

  const events = useQuery({
    queryKey: ["public-events"],
    queryFn: () => api.publicEvents.list(),
    retry: false,
  });
  const volunteer = useQuery({
    queryKey: ["public-volunteer"],
    queryFn: () => api.publicVolunteer.list(),
    retry: false,
  });

  const loading = events.isLoading || volunteer.isLoading;

  // Distinct event tags in use, for the tag filter row (tags apply to events only).
  const allTags = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const e of events.data ?? []) for (const t of e.tags ?? []) if (!m.has(t.id)) m.set(t.id, t);
    return Array.from(m.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [events.data]);

  const toggleTag = (id: string) =>
    setTagIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const items = useMemo(() => {
    // Tag filter narrows the events (an event matches ANY selected tag); volunteer
    // shifts carry no tags so they're left as-is.
    const evs = tagIds.length
      ? (events.data ?? []).filter((e) => (e.tags ?? []).some((t) => tagIds.includes(t.id)))
      : events.data ?? [];
    const all = [
      ...eventItems(evs),
      ...volunteerItems(volunteer.data ?? []),
    ];
    const kept = filter === "all" ? all : all.filter((i) => i.kind === filter);
    return kept.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [events.data, volunteer.data, filter, tagIds.join(",")]);

  // Bucket items by day-of-month for the visible month.
  const [yy, mm] = month.split("-").map(Number);
  const byDay = useMemo(() => {
    const map: Record<number, CalendarItem[]> = {};
    for (const it of items) {
      if (it.start.getFullYear() === yy && it.start.getMonth() === mm - 1) {
        (map[it.start.getDate()] ||= []).push(it);
      }
    }
    return map;
  }, [items, yy, mm]);

  const monthCount = Object.values(byDay).reduce((n, arr) => n + arr.length, 0);

  const first = new Date(yy, mm - 1, 1);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const lead = first.getDay();
  const cells: (number | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const shift = (delta: number) => setMonth(ym(new Date(yy, mm - 1 + delta, 1)));
  const today = new Date();

  return (
    <div className="min-h-screen bg-muted/30">
      <PublicNav />
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="mb-6 flex items-center gap-2">
          <img src="/chonk-mark.svg" alt="" className="h-9 w-auto" />
          <span className="text-base font-semibold tracking-tight">Chonk Cat Collective</span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight">What's happening</h1>
        <p className="mt-1 text-muted-foreground">
          Events and volunteer shifts, all in one place. Click anything to learn more or sign up.
        </p>

        {/* Controls: kind filter + legend */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border p-0.5">
            {([
              { key: "all", label: "All" },
              { key: "event", label: "Events" },
              { key: "volunteer", label: "Volunteering" },
            ] as const).map((o) => (
              <Button
                key={o.key}
                variant={filter === o.key ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setFilter(o.key)}
              >
                {o.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2.5 w-2.5 rounded-full", EVENT_DEFAULT.dot)} />
              <CalendarIcon className="h-3.5 w-3.5" /> Event
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("h-2.5 w-2.5 rounded-full", VOLUNTEER_PALETTE.dot)} />
              <HeartHandshake className="h-3.5 w-3.5" /> Volunteering
            </span>
          </div>
        </div>

        {/* Tag filter row — narrows the events shown (volunteer shifts are untagged) */}
        {allTags.length > 0 && filter !== "volunteer" && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs font-medium text-muted-foreground">Tags:</span>
            {allTags.map((t) => {
              const on = tagIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTag(t.id)}
                  className={cn(
                    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition",
                    on
                      ? t.color ? "border-transparent text-white" : "border-transparent bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                  style={on && t.color ? { backgroundColor: t.color } : undefined}
                >
                  {t.label}
                </button>
              );
            })}
            {tagIds.length > 0 && (
              <button type="button" onClick={() => setTagIds([])} className="ml-1 text-xs font-medium text-muted-foreground underline-offset-2 hover:underline">
                Clear
              </button>
            )}
          </div>
        )}

        <p className="mt-3 text-sm text-muted-foreground">
          {monthCount} thing{monthCount === 1 ? "" : "s"} this month
        </p>

        <div className="mt-4 rounded-xl border bg-background p-3">
          <div className="mb-3 flex items-center justify-between px-1">
            <h3 className="font-semibold">
              {first.toLocaleString("en-US", { month: "long", year: "numeric" })}
            </h3>
            <div className="flex gap-1">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => shift(-1)} aria-label="Previous month">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setMonth(ym(new Date()))}>
                Today
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => shift(1)} aria-label="Next month">
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-px text-center text-xs font-medium text-muted-foreground">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="pb-1">{d}</div>
            ))}
          </div>

          {loading ? (
            <p className="py-16 text-center text-muted-foreground">Loading…</p>
          ) : monthCount === 0 ? (
            <p className="py-16 text-center text-muted-foreground">
              Nothing scheduled this month — try another month.
            </p>
          ) : (
            <div className="grid grid-cols-7 gap-1">
              {cells.map((day, i) => {
                const isToday =
                  !!day &&
                  today.getFullYear() === yy &&
                  today.getMonth() === mm - 1 &&
                  today.getDate() === day;
                const dayItems = byDay[day ?? -1] ?? [];
                const shown = dayItems.slice(0, MAX_CHIPS);
                const extra = dayItems.length - shown.length;
                return (
                  <div
                    key={i}
                    className={cn(
                      "min-h-[92px] rounded-lg border p-1",
                      day ? "bg-background" : "bg-muted/20",
                      isToday ? "border-primary" : "border-border",
                    )}
                  >
                    {day && (
                      <div className={cn("px-1 text-xs", isToday ? "font-bold text-primary" : "text-muted-foreground")}>
                        {day}
                      </div>
                    )}
                    <div className="mt-0.5 space-y-0.5">
                      {shown.map((it) => {
                        const Icon = it.kind === "volunteer" ? HeartHandshake : CalendarIcon;
                        return (
                          <Link
                            key={it.id}
                            to={it.url}
                            title={`${it.title}${it.time ? ` · ${it.time}` : ""}`}
                            className={cn(
                              "flex items-center gap-1 truncate rounded px-1.5 py-0.5 text-[11px] font-medium",
                              it.palette.chip,
                            )}
                          >
                            <Icon className="h-3 w-3 shrink-0" />
                            <span className="truncate">{it.title}</span>
                          </Link>
                        );
                      })}
                      {extra > 0 && (
                        <div className="px-1.5 text-[11px] font-medium text-muted-foreground">
                          +{extra} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {(events.isError || volunteer.isError) && (
          <p className="mt-3 text-sm text-muted-foreground">
            Some items couldn't be loaded right now.
          </p>
        )}
      </div>
    </div>
  );
}
