// Shared helpers for the member-portal events UI: friendly type labels, a stable
// per-type color palette (calendar chips + legend), multi-day expansion, and
// in-code iCalendar/Google-Calendar generation. Frontend-only; no deps.
import type { EventItem } from "./api";

// Friendly labels for known event_type values. Unknown values fall back to a
// Title-Cased version of the raw string (see eventTypeLabel).
const TYPE_LABELS: Record<string, string> = {
  camp: "Camps",
  class: "Classes",
  event: "Events",
  fundraiser: "Fundraisers",
  adoption: "Adoptions",
  clinic: "Clinics",
  social: "Socials",
  volunteer_day: "Volunteer Days",
  trail_day: "Trail Days",
  education: "Education",
  other: "Other",
};

export function eventTypeLabel(type?: string): string {
  if (!type) return "Other";
  if (TYPE_LABELS[type]) return TYPE_LABELS[type];
  return type
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Stable color palette for event types. Each entry carries Tailwind classes for
// a calendar chip (bg + text + border) and a plain hex swatch for the legend.
// Types beyond the fixed set get a deterministic fallback from the palette pool.
export interface TypeColor {
  chip: string; // tailwind classes for calendar chips
  swatch: string; // tailwind bg class for legend dot
  hex: string; // hex for the legend swatch style (keeps swatch legible everywhere)
}

const PALETTE: TypeColor[] = [
  { chip: "bg-emerald-100 text-emerald-800 border-emerald-200", swatch: "bg-emerald-500", hex: "#10b981" },
  { chip: "bg-sky-100 text-sky-800 border-sky-200", swatch: "bg-sky-500", hex: "#0ea5e9" },
  { chip: "bg-violet-100 text-violet-800 border-violet-200", swatch: "bg-violet-500", hex: "#8b5cf6" },
  { chip: "bg-amber-100 text-amber-800 border-amber-200", swatch: "bg-amber-500", hex: "#f59e0b" },
  { chip: "bg-rose-100 text-rose-800 border-rose-200", swatch: "bg-rose-500", hex: "#f43f5e" },
  { chip: "bg-teal-100 text-teal-800 border-teal-200", swatch: "bg-teal-500", hex: "#14b8a6" },
  { chip: "bg-indigo-100 text-indigo-800 border-indigo-200", swatch: "bg-indigo-500", hex: "#6366f1" },
  { chip: "bg-orange-100 text-orange-800 border-orange-200", swatch: "bg-orange-500", hex: "#f97316" },
  { chip: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200", swatch: "bg-fuchsia-500", hex: "#d946ef" },
  { chip: "bg-lime-100 text-lime-800 border-lime-200", swatch: "bg-lime-500", hex: "#84cc16" },
  { chip: "bg-cyan-100 text-cyan-800 border-cyan-200", swatch: "bg-cyan-500", hex: "#06b6d4" },
];

// Fixed assignments so the most common types keep the same color across sessions.
const TYPE_INDEX: Record<string, number> = {
  camp: 0,
  class: 1,
  event: 2,
  fundraiser: 3,
  adoption: 4,
  clinic: 5,
  social: 6,
  volunteer_day: 7,
  trail_day: 8,
  education: 9,
  other: 10,
};

const UNTYPED = "__untyped__";

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function typeColor(type?: string): TypeColor {
  const key = type || UNTYPED;
  const idx = key in TYPE_INDEX ? TYPE_INDEX[key] : hashStr(key) % PALETTE.length;
  return PALETTE[idx % PALETTE.length];
}

// --- Multi-day expansion ------------------------------------------------------

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// eventDays returns every local calendar day an event touches. It unions the
// top-level [start_at..end_at] span with each occurrence's [start..end] span, so
// a multi-day event (or one with sessions across days) shows on each covered day.
export function eventDays(e: EventItem): Date[] {
  const spans: Array<[Date, Date]> = [];
  if (e.start_at) {
    const s = new Date(e.start_at);
    const en = e.end_at ? new Date(e.end_at) : s;
    spans.push([s, en]);
  }
  for (const o of e.occurrences ?? []) {
    if (!o.start_at) continue;
    const s = new Date(o.start_at);
    const en = o.end_at ? new Date(o.end_at) : s;
    spans.push([s, en]);
  }
  const seen = new Set<number>();
  const out: Date[] = [];
  for (const [s, en] of spans) {
    let cur = startOfDay(s);
    const last = startOfDay(en);
    // Guard against inverted ranges and runaways.
    let guard = 0;
    while (cur.getTime() <= last.getTime() && guard < 366) {
      const t = cur.getTime();
      if (!seen.has(t)) {
        seen.add(t);
        out.push(new Date(cur));
      }
      cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
      guard++;
    }
  }
  return out;
}

// --- Calendar export ----------------------------------------------------------

// toICSDate formats a Date as a UTC iCalendar timestamp: YYYYMMDDTHHMMSSZ.
export function toICSDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

// escapeICS escapes text per RFC 5545: backslash, comma, semicolon, and newline.
function escapeICS(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

// eventTimes resolves start/end Dates for an event, defaulting end to +1h.
export function eventTimes(e: EventItem): { start: Date; end: Date } | null {
  if (!e.start_at) return null;
  const start = new Date(e.start_at);
  const end = e.end_at ? new Date(e.end_at) : new Date(start.getTime() + 60 * 60 * 1000);
  return { start, end };
}

// buildICS returns a complete single-VEVENT iCalendar document for an event.
export function buildICS(e: EventItem): string {
  const times = eventTimes(e);
  if (!times) return "";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Chonk CRM//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@chonkcrm.com`,
    `DTSTAMP:${toICSDate(new Date())}`,
    `DTSTART:${toICSDate(times.start)}`,
    `DTEND:${toICSDate(times.end)}`,
    `SUMMARY:${escapeICS(e.title)}`,
  ];
  if (e.location) lines.push(`LOCATION:${escapeICS(e.location)}`);
  if (e.description) lines.push(`DESCRIPTION:${escapeICS(e.description)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

// googleCalendarUrl builds a Google Calendar "add event" template link.
export function googleCalendarUrl(e: EventItem): string | null {
  const times = eventTimes(e);
  if (!times) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${toICSDate(times.start)}/${toICSDate(times.end)}`,
  });
  if (e.location) params.set("location", e.location);
  if (e.description) params.set("details", e.description);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
