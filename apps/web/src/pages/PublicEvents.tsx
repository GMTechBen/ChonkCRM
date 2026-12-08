import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, List as ListIcon, MapPin, Search, X, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { api, money, type EventItem, type Tag } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PublicNav } from "@/components/PublicNav";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const priceLabel = (e: EventItem) => {
  if (!e.prices || e.prices.length === 0) return "Free";
  const min = Math.min(...e.prices.map((p) => p.amount_cents));
  return e.prices.length > 1 ? `from ${money(min)}` : money(min);
};
const spotsLeft = (e: EventItem) => (e.capacity > 0 ? Math.max(0, e.capacity - e.registered) : null);

export function PublicEvents() {
  const [sp, setSp] = useSearchParams();
  const view = sp.get("view") === "calendar" ? "calendar" : "list";
  const q = sp.get("q") ?? "";
  const type = sp.get("type") ?? "";
  const chapter = sp.get("chapter") ?? "";
  const price = sp.get("price") ?? "";
  const selectedTags = (sp.get("tags") ?? "").split(",").filter(Boolean);

  const events = useQuery({ queryKey: ["public-events"], queryFn: () => api.publicEvents.list() });
  const chapters = useQuery({ queryKey: ["public-chapters"], queryFn: () => api.chapters() });

  const setParam = (k: string, v: string) =>
    setSp((prev) => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const toggleTag = (id: string) =>
    setSp((prev) => {
      const cur = (prev.get("tags") ?? "").split(",").filter(Boolean);
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      const n = new URLSearchParams(prev);
      if (next.length) n.set("tags", next.join(",")); else n.delete("tags");
      return n;
    }, { replace: true });

  const chapterName = (id?: string) => chapters.data?.find((c) => c.id === id)?.name;
  const hasFilters = !!(q || type || chapter || price || selectedTags.length);

  const types = useMemo(
    () => Array.from(new Set((events.data ?? []).map((e) => e.event_type).filter(Boolean))) as string[],
    [events.data],
  );

  // Distinct event tags present across the loaded events (for the tag filter row).
  const allTags = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const e of events.data ?? []) for (const t of e.tags ?? []) if (!m.has(t.id)) m.set(t.id, t);
    return Array.from(m.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [events.data]);

  const filtered = useMemo(() => {
    let list = events.data ?? [];
    if (q) { const s = q.toLowerCase(); list = list.filter((e) => e.title.toLowerCase().includes(s) || (e.location ?? "").toLowerCase().includes(s)); }
    if (type) list = list.filter((e) => e.event_type === type);
    if (chapter) list = list.filter((e) => e.chapter_id === chapter);
    if (price === "free") list = list.filter((e) => !(e.prices && e.prices.length));
    if (price === "paid") list = list.filter((e) => e.prices && e.prices.length);
    // Tag filter: an event matches if it carries ANY of the selected tags (OR).
    if (selectedTags.length) list = list.filter((e) => (e.tags ?? []).some((t) => selectedTags.includes(t.id)));
    return list;
  }, [events.data, q, type, chapter, price, selectedTags.join(",")]);

  return (
    <div className="min-h-screen bg-muted/30">
      <PublicNav />
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="mb-6 flex items-center gap-2">
          <img src="/chonk-mark.svg" alt="" className="h-9 w-auto" />
          <span className="text-base font-semibold tracking-tight">Chonk Cat Collective</span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight">Upcoming events</h1>
        <p className="mt-1 text-muted-foreground">Adoption fairs, clinics, socials & more — find one and sign up.</p>

        {/* Filter bar */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setParam("q", e.target.value)} placeholder="Search events or places…" className="pl-8" />
          </div>
          <Select value={type || "all"} onValueChange={(v) => setParam("type", v === "all" ? "" : v)}>
            <SelectTrigger className="w-[150px] capitalize"><SelectValue placeholder="All types" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {types.map((t) => <SelectItem key={t} value={t} className="capitalize">{t.replace("_", " ")}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={chapter || "all"} onValueChange={(v) => setParam("chapter", v === "all" ? "" : v)}>
            <SelectTrigger className="w-[170px]"><SelectValue placeholder="All chapters" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All chapters</SelectItem>
              {(chapters.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={price || "all"} onValueChange={(v) => setParam("price", v === "all" ? "" : v)}>
            <SelectTrigger className="w-[120px]"><SelectValue placeholder="Any price" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any price</SelectItem>
              <SelectItem value="free">Free</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={() => setSp((p) => { const n = new URLSearchParams(p); ["q", "type", "chapter", "price", "tags"].forEach((k) => n.delete(k)); return n; }, { replace: true })}>
              <X className="mr-1 h-3.5 w-3.5" /> Clear
            </Button>
          )}
          <div className="ml-auto flex rounded-lg border p-0.5">
            <Button variant={view === "list" ? "secondary" : "ghost"} size="sm" onClick={() => setParam("view", "")}><ListIcon className="mr-1.5 h-4 w-4" /> List</Button>
            <Button variant={view === "calendar" ? "secondary" : "ghost"} size="sm" onClick={() => setParam("view", "calendar")}><CalendarDays className="mr-1.5 h-4 w-4" /> Calendar</Button>
          </div>
        </div>

        {/* Tag filter row — toggleable chips for every event tag in use */}
        {allTags.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs font-medium text-muted-foreground">Tags:</span>
            {allTags.map((t) => {
              const on = selectedTags.includes(t.id);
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
          </div>
        )}

        <p className="mt-3 text-sm text-muted-foreground">{filtered.length} event{filtered.length === 1 ? "" : "s"}{hasFilters ? " match your filters" : ""}</p>

        <div className="mt-4">
          {events.isLoading ? (
            <p className="py-16 text-center text-muted-foreground">Loading…</p>
          ) : view === "calendar" ? (
            <CalendarView events={filtered} monthStr={sp.get("month") || ymd(new Date())} onMonth={(m) => setParam("month", m)} />
          ) : (
            <ListView events={filtered} chapterName={chapterName} />
          )}
        </div>
      </div>
    </div>
  );
}

function ListView({ events, chapterName }: { events: EventItem[]; chapterName: (id?: string) => string | undefined }) {
  if (events.length === 0) return <p className="rounded-xl border bg-background py-16 text-center text-muted-foreground">No events match — try clearing filters.</p>;
  return (
    <div className="space-y-3">
      {events.map((e) => {
        const d = e.start_at ? new Date(e.start_at) : null;
        const left = spotsLeft(e);
        return (
          <Link key={e.id} to={`/e/${e.slug}`} className="flex items-center gap-4 rounded-xl border bg-background p-4 transition hover:border-primary/40 hover:shadow-sm">
            <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-primary/10 text-primary">
              {d ? <><span className="text-[11px] font-semibold uppercase leading-none">{d.toLocaleString("en-US", { month: "short" })}</span><span className="text-xl font-bold leading-tight">{d.getDate()}</span></> : <CalendarDays className="h-5 w-5" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3 className="truncate font-semibold">{e.title}</h3>
                {e.event_type && <Badge variant="muted" className="capitalize">{e.event_type.replace("_", " ")}</Badge>}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                {d && <span>{d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>}
                {e.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{e.location}</span>}
                {chapterName(e.chapter_id) && <span>· {chapterName(e.chapter_id)}</span>}
                {left !== null && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{left > 0 ? `${left} spots left` : "Full"}</span>}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-semibold">{priceLabel(e)}</div>
              <span className="text-xs font-medium text-primary">Register →</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function CalendarView({ events, monthStr, onMonth }: { events: EventItem[]; monthStr: string; onMonth: (m: string) => void }) {
  const [yy, mm] = monthStr.split("-").map(Number);
  const first = new Date(yy, mm - 1, 1);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const lead = first.getDay();
  const byDay: Record<number, EventItem[]> = {};
  for (const e of events) {
    if (!e.start_at) continue;
    const d = new Date(e.start_at);
    if (d.getFullYear() === yy && d.getMonth() === mm - 1) (byDay[d.getDate()] ||= []).push(e);
  }
  const shift = (delta: number) => { const d = new Date(yy, mm - 1 + delta, 1); onMonth(ymd(d)); };
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const today = new Date();

  return (
    <div className="rounded-xl border bg-background p-3">
      <div className="mb-3 flex items-center justify-between px-1">
        <h3 className="font-semibold">{first.toLocaleString("en-US", { month: "long", year: "numeric" })}</h3>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={() => onMonth(ymd(new Date()))}>Today</Button>
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-px text-center text-xs font-medium text-muted-foreground">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="pb-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          const isToday = day && today.getFullYear() === yy && today.getMonth() === mm - 1 && today.getDate() === day;
          return (
            <div key={i} className={`min-h-[84px] rounded-lg border p-1 ${day ? "bg-background" : "bg-muted/20"} ${isToday ? "border-primary" : "border-border"}`}>
              {day && <div className={`px-1 text-xs ${isToday ? "font-bold text-primary" : "text-muted-foreground"}`}>{day}</div>}
              <div className="mt-0.5 space-y-0.5">
                {(byDay[day ?? -1] ?? []).map((e) => (
                  <Link key={e.id} to={`/e/${e.slug}`} title={e.title} className="block truncate rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20">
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
