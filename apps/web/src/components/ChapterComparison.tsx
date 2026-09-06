import { useMemo, useState } from "react";
import { TrendingUp, TrendingDown, Info } from "lucide-react";
import { money, type ChapterStat } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ScatterMini } from "@/components/charts";
import { cn } from "@/lib/utils";

type Denom = "members" | "contacts";

type Kpi = {
  key: string;
  label: (d: Denom) => string;
  short: string;
  fmt: (n: number) => string;
  core?: boolean;
  // value per chapter; cap is the chosen denominator count, members always passed for rates
  value: (c: ChapterStat, cap: number, members: number) => number;
};

const pct = (n: number) => `${n.toFixed(0)}%`;
const dec = (n: number) => n.toFixed(1);
const safe = (num: number, den: number) => (den > 0 ? num / den : 0);

const KPIS: Kpi[] = [
  { key: "giving", core: true, short: "Giving", label: (d) => `Giving / ${d === "members" ? "member" : "contact"}`, fmt: (n) => money(Math.round(n)), value: (c, cap) => safe(c.revenue_cents, cap) },
  { key: "hours", core: true, short: "Volunteer hrs", label: (d) => `Volunteer hrs / ${d === "members" ? "member" : "contact"}`, fmt: dec, value: (c, cap) => safe(c.volunteer_hours, cap) },
  { key: "participation", core: true, short: "Event participation", label: (d) => `Event regs / ${d === "members" ? "member" : "contact"}`, fmt: dec, value: (c, cap) => safe(c.registrations, cap) },
  { key: "donorRate", core: true, short: "Donor participation", label: () => "Donor participation (% of contacts)", fmt: pct, value: (c) => safe(c.donors, c.contacts) * 100 },
  { key: "volRate", short: "Volunteer participation", label: () => "Volunteer participation (% of contacts)", fmt: pct, value: (c) => safe(c.active_volunteers, c.contacts) * 100 },
  { key: "sustainerRate", short: "Sustainer rate", label: () => "Sustainer rate (% of contacts)", fmt: pct, value: (c) => safe(c.sustainers, c.contacts) * 100 },
  { key: "retention", short: "Retention", label: () => "Member retention", fmt: pct, value: (c) => safe(c.members, c.total_memberships) * 100 },
  { key: "classes", short: "Classes / 100", label: (d) => `Classes / 100 ${d === "members" ? "members" : "contacts"}`, fmt: dec, value: (c, cap) => safe(c.classes, cap) * 100 },
  { key: "growth", short: "New members / 100", label: (d) => `New members / 100 ${d === "members" ? "members" : "contacts"}`, fmt: dec, value: (c, cap) => safe(c.new_members, cap) * 100 },
  { key: "avgGift", short: "Avg gift", label: () => "Average gift", fmt: (n) => money(Math.round(n)), value: (c) => safe(c.revenue_cents, c.gifts) },
];

// pastel red-50 → amber-50 → emerald-50 heat scale (keeps dark text readable)
function lerp(a: number[], b: number[], t: number) {
  return a.map((x, i) => Math.round(x + (b[i] - x) * t));
}
function heatBg(t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const rgb = c < 0.5 ? lerp([254, 226, 226], [254, 243, 199], c * 2) : lerp([254, 243, 199], [209, 250, 229], (c - 0.5) * 2);
  return `rgb(${rgb.join(",")})`;
}

export function ChapterComparison({ rows }: { rows: ChapterStat[] }) {
  const [denom, setDenom] = useState<Denom>("members");
  const [leadKey, setLeadKey] = useState("giving");
  const [sortKey, setSortKey] = useState("giving");

  // exclude the statewide catch-all; a chapter needs the chosen denominator > 0
  const chapters = useMemo(
    () => rows.filter((c) => c.slug !== "all-chapters"),
    [rows],
  );

  // value matrix + per-KPI min/max/avg
  const stats = useMemo(() => {
    const cap = (c: ChapterStat) => (denom === "members" ? c.members : c.contacts);
    const perKpi: Record<string, { min: number; max: number; avg: number; vals: Record<string, number> }> = {};
    for (const k of KPIS) {
      const vals: Record<string, number> = {};
      for (const c of chapters) vals[c.chapter_id] = k.value(c, cap(c), c.members);
      const arr = Object.values(vals);
      const min = Math.min(...arr, 0);
      const max = Math.max(...arr, 0);
      const avg = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
      perKpi[k.key] = { min, max, avg, vals };
    }
    return perKpi;
  }, [chapters, denom]);

  const sorted = useMemo(() => {
    const v = stats[sortKey]?.vals ?? {};
    return [...chapters].sort((a, b) => (v[b.chapter_id] ?? 0) - (v[a.chapter_id] ?? 0));
  }, [chapters, stats, sortKey]);

  const leadKpi = KPIS.find((k) => k.key === leadKey)!;
  const leadStat = stats[leadKey];
  const leadSorted = useMemo(
    () => [...chapters].sort((a, b) => (leadStat.vals[b.chapter_id] ?? 0) - (leadStat.vals[a.chapter_id] ?? 0)),
    [chapters, leadStat],
  );
  const leadMax = Math.max(leadStat.max, 1);

  // insights: biggest over/under-performer vs average on core KPIs
  const insights = useMemo(() => {
    const out: { icon: "up" | "down"; text: string }[] = [];
    for (const k of KPIS.filter((x) => x.core)) {
      const st = stats[k.key];
      if (!st || st.avg <= 0) continue;
      const top = chapters.reduce((a, b) => (st.vals[b.chapter_id] > st.vals[a.chapter_id] ? b : a));
      const bot = chapters.reduce((a, b) => (st.vals[b.chapter_id] < st.vals[a.chapter_id] ? b : a));
      const topX = st.vals[top.chapter_id] / st.avg;
      const botX = st.vals[bot.chapter_id] / st.avg;
      if (topX >= 1.4) out.push({ icon: "up", text: `${top.name} leads ${k.short.toLowerCase()} at ${k.fmt(st.vals[top.chapter_id])} (${topX.toFixed(1)}× network avg).` });
      if (botX <= 0.6) out.push({ icon: "down", text: `${bot.name} trails on ${k.short.toLowerCase()} at ${k.fmt(st.vals[bot.chapter_id])} (${(botX * 100).toFixed(0)}% of avg) — a support opportunity.` });
    }
    return out.slice(0, 5);
  }, [chapters, stats]);

  const scatter = useMemo(() => {
    const cap = (c: ChapterStat) => (denom === "members" ? c.members : c.contacts);
    return chapters.map((c) => ({ name: c.name, giving: safe(c.revenue_cents, cap(c)) / 100, hours: safe(c.volunteer_hours, cap(c)) }));
  }, [chapters, denom]);

  if (chapters.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground">No chapter data.</p>;

  return (
    <div className="space-y-4">
      {/* controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Every metric normalized so chapters compare on effectiveness, not size. Benchmarked against the network average.</p>
        <div className="flex items-center gap-1 rounded-lg border bg-card p-0.5 text-xs">
          {(["members", "contacts"] as Denom[]).map((d) => (
            <button key={d} onClick={() => setDenom(d)}
              className={cn("rounded-md px-2.5 py-1 font-medium capitalize transition-colors", denom === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              Per {d === "members" ? "member" : "contact"}
            </button>
          ))}
        </div>
      </div>

      {/* insights */}
      {insights.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Info className="h-4 w-4 text-brand" /> What stands out</CardTitle></CardHeader>
          <CardContent className="space-y-1.5">
            {insights.map((ins, i) => (
              <p key={i} className="flex items-start gap-2 text-sm">
                {ins.icon === "up" ? <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />}
                <span>{ins.text}</span>
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {/* leaderboard */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Leaderboard</CardTitle>
          <CardDescription>Ranked by a single KPI, with the network average marked.</CardDescription>
          <div className="mt-2 flex flex-wrap gap-1">
            {KPIS.filter((k) => k.core).map((k) => (
              <button key={k.key} onClick={() => setLeadKey(k.key)}
                className={cn("rounded-full border px-2.5 py-0.5 text-xs transition-colors", leadKey === k.key ? "border-primary bg-primary/5 text-primary" : "text-muted-foreground hover:bg-accent")}>
                {k.short}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-1.5">
            {leadSorted.map((c) => {
              const v = leadStat.vals[c.chapter_id] ?? 0;
              const w = Math.max(2, (v / leadMax) * 100);
              const avgPct = (leadStat.avg / leadMax) * 100;
              const above = v >= leadStat.avg;
              return (
                <div key={c.chapter_id} className="flex items-center gap-3">
                  <span className="w-36 shrink-0 truncate text-sm">{c.name}</span>
                  <div className="relative h-6 flex-1 rounded bg-muted/50">
                    <div className={cn("h-full rounded", above ? "bg-emerald-500/70" : "bg-amber-400/70")} style={{ width: `${w}%` }} />
                    <div className="absolute top-0 h-full border-l-2 border-dashed border-foreground/40" style={{ left: `${avgPct}%` }} title={`Network avg: ${leadKpi.fmt(leadStat.avg)}`} />
                  </div>
                  <span className="w-20 shrink-0 text-right text-sm font-medium tabular-nums">{leadKpi.fmt(v)}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Dashed line = network average ({leadKpi.fmt(leadStat.avg)}).</p>
        </CardContent>
      </Card>

      {/* quadrant scatter — giving vs volunteering per capita */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Giving vs. volunteering</CardTitle>
          <CardDescription>Each chapter plotted per {denom === "members" ? "member" : "contact"}. Dashed lines = network average, splitting the field into four archetypes (top-right = strong on both).</CardDescription>
        </CardHeader>
        <CardContent>
          <ScatterMini
            data={scatter} xKey="giving" yKey="hours" nameKey="name" height={320}
            xLabel="Giving per capita" yLabel="Volunteer hrs per capita"
            xFmt={(v) => `$${v.toFixed(0)}`} yFmt={(v) => v.toFixed(0)}
          />
        </CardContent>
      </Card>

      {/* heatmap matrix */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Comparison matrix</CardTitle>
          <CardDescription>Green = top of the network, red = bottom, on each column. Click a column to sort.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-card px-3 py-2 text-left text-xs font-medium text-muted-foreground">Chapter</th>
                {KPIS.map((k) => (
                  <th key={k.key} onClick={() => setSortKey(k.key)} title={k.label(denom)}
                    className={cn("cursor-pointer whitespace-nowrap px-2 py-2 text-right text-xs font-medium hover:text-foreground", sortKey === k.key ? "text-foreground" : "text-muted-foreground")}>
                    {k.short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((c) => (
                <tr key={c.chapter_id}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-card px-3 py-1.5 font-medium">{c.name}</td>
                  {KPIS.map((k) => {
                    const st = stats[k.key];
                    const v = st.vals[c.chapter_id] ?? 0;
                    const t = st.max > st.min ? (v - st.min) / (st.max - st.min) : 0.5;
                    return (
                      <td key={k.key} className="px-2 py-1.5 text-right tabular-nums" style={{ backgroundColor: heatBg(t) }}>
                        <span className="text-foreground/90">{k.fmt(v)}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td className="sticky left-0 z-10 bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground">Network avg</td>
                {KPIS.map((k) => (
                  <td key={k.key} className="px-2 py-1.5 text-right text-xs font-semibold tabular-nums text-muted-foreground">{k.fmt(stats[k.key].avg)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
