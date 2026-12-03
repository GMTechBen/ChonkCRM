import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  DollarSign, TrendingUp, Users, IdCard, Repeat, Calendar, CheckSquare, Target, Briefcase,
  HandCoins, Award, HeartPulse, HandHeart, PiggyBank, Mail, MapPin, Activity as ActivityIcon,
  CalendarClock, PartyPopper,
} from "lucide-react";
import { api, money, type DashWidget, type DashboardStats } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Viz, type VizKind, type Row } from "./Viz";
import { cn } from "@/lib/utils";

type Cat = "Fundraising" | "Pipeline" | "People" | "Comms" | "Activity";
export type SettingDef =
  | { key: string; label: string; type: "select"; options: { value: string; label: string }[]; default: string }
  | { key: string; label: string; type: "number"; default: number; min?: number; max?: number };
type WP = { config: Record<string, unknown> };
export interface WidgetDef {
  type: string;
  title: string;
  category: Cat;
  icon: React.ComponentType<{ className?: string }>;
  w: number;
  h: number;
  perm?: string;
  settings?: SettingDef[];
  Component: React.FC<WP>;
}

export function hasPerm(perms: string[] | undefined, needed?: string) {
  if (!needed) return true;
  if (!perms) return false;
  if (perms.includes("*") || perms.includes(needed)) return true;
  return perms.includes(`${needed.split(".")[0]}.*`);
}

// Merge a widget's saved config over its schema defaults.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cfg(settings: SettingDef[] | undefined, raw: Record<string, unknown>): Record<string, any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: Record<string, any> = {};
  for (const s of settings ?? []) out[s.key] = raw[s.key] ?? s.default;
  return out;
}
const vizSetting = (opts: { value: string; label: string }[], def: string): SettingDef =>
  ({ key: "viz", label: "Chart", type: "select", options: opts, default: def });
const limitSetting = (def: number): SettingDef => ({ key: "limit", label: "Rows", type: "number", default: def, min: 3, max: 25 });
const BAR = { value: "bar", label: "Bar" };
const LINE = { value: "area", label: "Line" };
const DONUT = { value: "donut", label: "Donut" };
const TABLE = { value: "table", label: "Table" };

// ---- shared render helpers ----
function KpiCard({ label, value, sub, icon: Icon, accent = "text-primary" }: {
  label: string; value: string; sub?: string; icon: React.ComponentType<{ className?: string }>; accent?: string;
}) {
  return (
    <Card className="h-full">
      <CardContent className="flex h-full items-center gap-4 p-5">
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent", accent)}><Icon className="h-5 w-5" /></div>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="truncate text-2xl font-semibold tracking-tight">{value}</p>
          {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
function Frame({ title, children, to }: { title: string; children: React.ReactNode; to?: string }) {
  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-1">
        <CardTitle className="truncate text-sm font-medium">{title}</CardTitle>
        {to && <Link to={to} className="shrink-0 text-xs text-muted-foreground hover:text-primary">View →</Link>}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 pt-2">{children}</CardContent>
    </Card>
  );
}
const k = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`);
const mm = (month: string) => month.slice(5);

// ---- KPI widgets (fixed, ignore config) ----
// Global dashboard time window, provided by the Dashboard page. `days<=0` = all time.
export const DashTimeframe = createContext<{ days: number; label: string }>({ days: 30, label: "last 30 days" });

function useDash() {
  const { days } = useContext(DashTimeframe);
  return useQuery({ queryKey: ["dashboard", days], queryFn: () => api.reports.dashboard(days) });
}
function kpi(label: string, icon: WidgetDef["icon"], accent: string, use: () => string): React.FC<WP> {
  return function W() { return <KpiCard label={label} value={use()} icon={icon} accent={accent} />; };
}
const dashVal = (pick: (d: DashboardStats) => string) => () => { const q = useDash(); return q.data ? pick(q.data) : "…"; };

// Range-aware KPI: label + value both reflect the selected time window.
function rangeKpi(label: string, icon: WidgetDef["icon"], accent: string, pick: (d: DashboardStats) => string): React.FC<WP> {
  return function W() {
    const { label: tf } = useContext(DashTimeframe);
    const q = useDash();
    return <KpiCard label={`${label} · ${tf}`} value={q.data ? pick(q.data) : "…"} icon={icon} accent={accent} />;
  };
}

// ---- config-aware chart/list widgets ----
const trendSettings: SettingDef[] = [
  { key: "months", label: "Range", type: "select", options: [{ value: "6", label: "6 months" }, { value: "12", label: "12 months" }, { value: "24", label: "24 months" }], default: "12" },
  vizSetting([LINE, BAR], "area"),
];
function GivingTrendW({ config }: WP) {
  const c = cfg(trendSettings, config);
  const months = parseInt(String(c.months), 10);
  const q = useQuery({ queryKey: ["giving-trend", months], queryFn: () => api.reports.givingTrend(months) });
  const data: Row[] = (q.data ?? []).map((t) => ({ name: mm(t.month), value: t.cents / 100 }));
  return <Frame title="Giving trend" to="/reports"><Viz kind={c.viz as VizKind} data={data} fmt={k} /></Frame>;
}

const breakdown = (dimDefault: string): SettingDef[] => [
  { key: "dimension", label: "Group by", type: "select", options: [{ value: "fund", label: "Fund" }, { value: "campaign", label: "Campaign" }], default: dimDefault },
  vizSetting([BAR, DONUT, TABLE], "bar"),
];
function GivingBreakdownW(settings: SettingDef[]) {
  return function W({ config }: WP) {
    const c = cfg(settings, config);
    const q = useQuery({ queryKey: ["giving-summary"], queryFn: api.reports.givingSummary });
    const src = c.dimension === "campaign" ? q.data?.by_campaign : q.data?.by_fund;
    const data: Row[] = (src ?? []).slice(0, 8).map((b) => ({ name: b.label, value: b.cents / 100 }));
    return <Frame title={c.dimension === "campaign" ? "Giving by campaign" : "Giving by fund"}><Viz kind={c.viz as VizKind} data={data} fmt={k} colorOffset={c.dimension === "campaign" ? 2 : 0} /></Frame>;
  };
}

const pipelineSettings: SettingDef[] = [
  { key: "metric", label: "Metric", type: "select", options: [{ value: "weighted", label: "Weighted value" }, { value: "total", label: "Total value" }, { value: "count", label: "Deal count" }], default: "weighted" },
  vizSetting([BAR, TABLE], "bar"),
];
function PipelineW({ config }: WP) {
  const c = cfg(pipelineSettings, config);
  const q = useQuery({ queryKey: ["pipeline-summary"], queryFn: api.pipeline.summary });
  const money$ = c.metric !== "count";
  const data: Row[] = (q.data?.by_stage ?? []).map((s) => ({ name: s.label, value: c.metric === "count" ? s.count : (c.metric === "total" ? s.total_cents : s.weighted_cents) / 100 }));
  return <Frame title="Pipeline by stage" to="/pipeline"><Viz kind={c.viz as VizKind} data={data} fmt={money$ ? k : undefined} colorOffset={1} /></Frame>;
}

const chapterSettings: SettingDef[] = [
  { key: "metric", label: "Metric", type: "select", options: [{ value: "revenue", label: "Revenue" }, { value: "contacts", label: "Contacts" }, { value: "members", label: "Members" }, { value: "volunteer_hours", label: "Volunteer hours" }], default: "revenue" },
  vizSetting([BAR, TABLE], "bar"),
];
function ChaptersW({ config }: WP) {
  const c = cfg(chapterSettings, config);
  const q = useQuery({ queryKey: ["chapter-stats"], queryFn: api.reports.chapters });
  const m = c.metric as "revenue" | "contacts" | "members" | "volunteer_hours";
  const rows = [...(q.data ?? [])].map((ch) => ({ name: ch.name, value: m === "revenue" ? ch.revenue_cents / 100 : m === "volunteer_hours" ? ch.volunteer_hours : (ch as unknown as Record<string, number>)[m] }));
  const data: Row[] = rows.sort((a, b) => b.value - a.value).slice(0, 8);
  return <Frame title="By chapter" to="/chapters"><Viz kind={c.viz as VizKind} data={data} fmt={m === "revenue" ? k : (v) => String(Math.round(v))} /></Frame>;
}

const membershipSettings: SettingDef[] = [vizSetting([DONUT, BAR, TABLE], "donut")];
function MembershipW({ config }: WP) {
  const c = cfg(membershipSettings, config);
  const q = useQuery({ queryKey: ["membership-counts"], queryFn: api.memberships.counts });
  const data: Row[] = Object.entries(q.data ?? {}).map(([name, value]) => ({ name, value }));
  return <Frame title="Membership mix"><Viz kind={c.viz as VizKind} data={data} /></Frame>;
}

const volSettings: SettingDef[] = [
  { key: "metric", label: "Data", type: "select", options: [{ value: "hours_by_month", label: "Hours by month" }, { value: "top_skills", label: "Top skills" }, { value: "top_volunteers", label: "Top volunteers" }], default: "hours_by_month" },
  vizSetting([LINE, BAR, TABLE], "area"),
];
function VolunteerW({ config }: WP) {
  const c = cfg(volSettings, config);
  const q = useQuery({ queryKey: ["volunteer-stats"], queryFn: api.reports.volunteerStats });
  const s = q.data;
  let data: Row[] = [];
  let title = "Volunteer hours by month";
  let fmt: ((v: number) => string) | undefined = (v) => `${Math.round(v)}h`;
  if (c.metric === "top_skills") { data = (s?.top_skills ?? []).map((x) => ({ name: x.name, value: x.count })); title = "Top volunteer skills"; fmt = undefined; }
  else if (c.metric === "top_volunteers") { data = (s?.top_volunteers ?? []).map((x) => ({ name: x.name, value: Math.round(x.hours) })); title = "Top volunteers"; fmt = (v) => `${v}h`; }
  else { data = (s?.hours_by_month ?? []).map((mo) => ({ name: mm(mo.month), value: mo.hours })); }
  return <Frame title={title} to="/volunteers"><Viz kind={c.viz as VizKind} data={data} fmt={fmt} /></Frame>;
}

const emailSettings: SettingDef[] = [
  { key: "metric", label: "Metric", type: "select", options: [{ value: "opened", label: "Opens" }, { value: "clicked", label: "Clicks" }, { value: "sent", label: "Sent" }], default: "opened" },
  vizSetting([LINE, BAR], "area"),
];
function EmailW({ config }: WP) {
  const c = cfg(emailSettings, config);
  const q = useQuery({ queryKey: ["email-analytics"], queryFn: api.comms.analytics });
  const d = q.data;
  const m = c.metric as "opened" | "clicked" | "sent";
  const data: Row[] = (d?.timeline ?? []).map((t) => ({ name: t.day.slice(5), value: t[m] }));
  return (
    <Frame title="Email engagement" to="/comms/analytics">
      {d && <div className="mb-2 flex gap-6 text-sm"><span><span className="font-semibold text-emerald-600">{d.open_rate.toFixed(0)}%</span> open</span><span><span className="font-semibold text-blue-600">{d.click_rate.toFixed(0)}%</span> click</span></div>}
      <Viz kind={c.viz as VizKind} data={data} height={140} />
    </Frame>
  );
}

// list widgets (limit config)
function ActivityW({ config }: WP) {
  const c = cfg([limitSetting(20)], config);
  const q = useQuery({ queryKey: ["recent-activity"], queryFn: () => api.reports.activities(25) });
  return <Frame title="Recent activity"><div className="space-y-2 overflow-y-auto pr-1">{(q.data ?? []).slice(0, Number(c.limit)).map((a) => (<Link key={a.id} to={`/contacts/${a.contact_id}`} className="flex items-center justify-between gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/50"><span className="min-w-0 truncate"><span className="font-medium">{a.contact_name}</span> <span className="text-muted-foreground">{a.subject || a.type}</span></span><span className="shrink-0 text-xs text-muted-foreground">{new Date(a.occurred_at).toLocaleDateString()}</span></Link>))}{q.data?.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No recent activity.</p>}</div></Frame>;
}
function MyTasksW({ config }: WP) {
  const c = cfg([limitSetting(10)], config);
  const q = useQuery({ queryKey: ["tasks", "mine"], queryFn: () => api.tasks.list("mine=true") });
  return <Frame title="My tasks" to="/tasks"><div className="space-y-1.5 overflow-y-auto">{(q.data ?? []).slice(0, Number(c.limit)).map((t) => (<div key={t.id} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate">{t.title}</span>{t.due_date && <span className="shrink-0 text-xs text-muted-foreground">{new Date(t.due_date).toLocaleDateString()}</span>}</div>))}{q.data?.length === 0 && <p className="flex items-center justify-center gap-1.5 py-6 text-center text-sm text-muted-foreground">No open tasks <PartyPopper className="h-4 w-4" /></p>}</div></Frame>;
}
function CampaignsW({ config }: WP) {
  const c = cfg([limitSetting(6)], config);
  const q = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const rows = (q.data ?? []).filter((x) => x.goal_cents > 0).slice(0, Number(c.limit));
  return <Frame title="Campaign progress"><div className="space-y-3">{rows.map((cp) => { const pct = Math.min(100, Math.round((cp.raised_cents / cp.goal_cents) * 100)); return (<div key={cp.id}><div className="mb-1 flex items-center justify-between text-sm"><Link to={`/campaigns/${cp.id}`} className="truncate font-medium hover:text-primary">{cp.name}</Link><span className="shrink-0 text-muted-foreground">{money(cp.raised_cents)} / {money(cp.goal_cents)}</span></div><div className="h-2 w-full rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} /></div></div>); })}{rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No campaigns with goals.</p>}</div></Frame>;
}
function LybuntW({ config }: WP) {
  const c = cfg([limitSetting(10)], config);
  const q = useQuery({ queryKey: ["retention"], queryFn: api.reports.retention });
  return <Frame title="Lapsed donors (LYBUNT)"><div className="space-y-1.5 overflow-y-auto">{(q.data?.lybunt ?? []).slice(0, Number(c.limit)).map((l) => (<Link key={l.contact_id} to={`/contacts/${l.contact_id}`} className="flex items-center justify-between gap-2 text-sm hover:text-primary"><span className="min-w-0 truncate">{l.display_name}</span><span className="shrink-0 text-xs text-muted-foreground">{money(l.lifetime_cents)}</span></Link>))}{(q.data?.lybunt?.length ?? 0) === 0 && <p className="flex items-center justify-center gap-1.5 py-6 text-center text-sm text-muted-foreground">None <PartyPopper className="h-4 w-4" /></p>}</div></Frame>;
}
function GrantDeadlinesW({ config }: WP) {
  const c = cfg([limitSetting(8)], config);
  const q = useQuery({ queryKey: ["grant-stats"], queryFn: api.grants.stats });
  return <Frame title="Grant deadlines" to="/grants"><div className="space-y-1.5 overflow-y-auto">{(q.data?.upcoming_deadlines ?? []).slice(0, Number(c.limit)).map((g) => (<Link key={g.id} to={`/grants/${g.id}`} className="flex items-center justify-between gap-2 text-sm hover:text-primary"><span className="min-w-0 truncate">{g.name}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(g.due_date).toLocaleDateString()}</span></Link>))}{(q.data?.upcoming_deadlines?.length ?? 0) === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No upcoming deadlines.</p>}</div></Frame>;
}
// ---- registry ----
export const WIDGETS: WidgetDef[] = [
  { type: "kpi_raised_ytd", title: "Raised YTD", category: "Fundraising", icon: DollarSign, w: 1, h: 1, perm: "donations.read", Component: kpi("Raised YTD", DollarSign, "text-emerald-600", dashVal((d) => money(d.raised_ytd_cents))) },
  { type: "kpi_raised_30d", title: "Raised (period)", category: "Fundraising", icon: TrendingUp, w: 1, h: 1, perm: "donations.read", Component: rangeKpi("Raised", TrendingUp, "text-emerald-600", (d) => money(d.raised_range_cents)) },
  { type: "kpi_donors_30d", title: "Donors (period)", category: "Fundraising", icon: Users, w: 1, h: 1, perm: "donations.read", Component: rangeKpi("Donors", Users, "text-primary", (d) => String(d.donors_range)) },
  { type: "kpi_gifts_range", title: "Gifts (period)", category: "Fundraising", icon: HandCoins, w: 1, h: 1, perm: "donations.read", Component: rangeKpi("Gifts", HandCoins, "text-blue-600", (d) => String(d.gifts_range)) },
  { type: "kpi_avg_gift_range", title: "Avg gift (period)", category: "Fundraising", icon: DollarSign, w: 1, h: 1, perm: "donations.read", Component: rangeKpi("Avg gift", DollarSign, "text-emerald-600", (d) => money(d.avg_gift_range_cents)) },
  { type: "kpi_recurring", title: "Recurring / month", category: "Fundraising", icon: Repeat, w: 1, h: 1, perm: "donations.read", Component: kpi("Recurring / mo", Repeat, "text-blue-600", dashVal((d) => money(d.recurring_monthly_cents))) },
  { type: "kpi_active_members", title: "Active members", category: "People", icon: IdCard, w: 1, h: 1, Component: kpi("Active members", IdCard, "text-primary", dashVal((d) => String(d.active_members))) },
  { type: "kpi_contacts", title: "Total contacts", category: "People", icon: Users, w: 1, h: 1, Component: kpi("Total contacts", Users, "text-primary", dashVal((d) => String(d.total_contacts))) },
  { type: "kpi_upcoming_events", title: "Upcoming events", category: "People", icon: Calendar, w: 1, h: 1, Component: kpi("Upcoming events", Calendar, "text-amber-600", dashVal((d) => String(d.upcoming_events))) },
  { type: "kpi_open_tasks", title: "My open tasks", category: "Activity", icon: CheckSquare, w: 1, h: 1, Component: function W() { const q = useQuery({ queryKey: ["task-counts"], queryFn: api.tasks.myCounts }); return <KpiCard label="My open tasks" value={q.data ? String(q.data.open) : "…"} sub={q.data ? `${q.data.overdue} overdue` : undefined} icon={CheckSquare} accent="text-primary" />; } },
  { type: "kpi_pipeline", title: "Weighted pipeline", category: "Pipeline", icon: Target, w: 1, h: 1, perm: "pipeline.read", Component: function W() { const q = useQuery({ queryKey: ["pipeline-summary"], queryFn: api.pipeline.summary }); return <KpiCard label="Weighted pipeline" value={q.data ? money(q.data.weighted_cents) : "…"} sub={q.data ? `${q.data.open_count} open` : undefined} icon={Target} accent="text-emerald-600" />; } },
  { type: "kpi_open_cases", title: "Open cases", category: "People", icon: Briefcase, w: 1, h: 1, perm: "cases.read", Component: function W() { const q = useQuery({ queryKey: ["case-stats"], queryFn: api.cases.stats }); return <KpiCard label="Open cases" value={q.data ? String(q.data.open) : "…"} icon={Briefcase} accent="text-amber-600" />; } },
  { type: "kpi_pledges", title: "Pledges outstanding", category: "Fundraising", icon: HandCoins, w: 1, h: 1, perm: "pledges.read", Component: function W() { const q = useQuery({ queryKey: ["pledge-stats"], queryFn: api.pledges.stats }); return <KpiCard label="Pledges outstanding" value={q.data ? money(q.data.outstanding_cents) : "…"} icon={HandCoins} accent="text-blue-600" />; } },
  { type: "kpi_grants", title: "Grants awarded", category: "Fundraising", icon: Award, w: 1, h: 1, perm: "grants.read", Component: function W() { const q = useQuery({ queryKey: ["grant-stats"], queryFn: api.grants.stats }); return <KpiCard label="Grants awarded" value={q.data ? money(q.data.total_awarded_cents) : "…"} icon={Award} accent="text-emerald-600" />; } },
  { type: "kpi_retention", title: "Donor retention", category: "Fundraising", icon: HeartPulse, w: 1, h: 1, perm: "donations.read", Component: function W() { const q = useQuery({ queryKey: ["retention"], queryFn: api.reports.retention }); return <KpiCard label="Donor retention" value={q.data ? `${q.data.retention_rate.toFixed(0)}%` : "…"} sub={q.data ? `${q.data.lybunt_count} LYBUNT` : undefined} icon={HeartPulse} accent="text-primary" />; } },
  { type: "kpi_volunteer_hours", title: "Volunteer hours", category: "People", icon: HandHeart, w: 1, h: 1, perm: "volunteers.read", Component: function W() { const q = useQuery({ queryKey: ["volunteer-stats"], queryFn: api.reports.volunteerStats }); return <KpiCard label="Volunteer hours" value={q.data ? String(Math.round(q.data.total_hours)) : "…"} sub={q.data ? `${q.data.active_volunteers} active` : undefined} icon={HandHeart} accent="text-amber-600" />; } },

  // charts (configurable)
  { type: "chart_giving_trend", title: "Giving trend", category: "Fundraising", icon: TrendingUp, w: 2, h: 3, perm: "donations.read", settings: trendSettings, Component: GivingTrendW },
  { type: "chart_by_fund", title: "Giving breakdown", category: "Fundraising", icon: PiggyBank, w: 2, h: 3, perm: "donations.read", settings: breakdown("fund"), Component: GivingBreakdownW(breakdown("fund")) },
  { type: "chart_by_campaign", title: "Giving by campaign", category: "Fundraising", icon: Target, w: 2, h: 3, perm: "donations.read", settings: breakdown("campaign"), Component: GivingBreakdownW(breakdown("campaign")) },
  { type: "chart_pipeline", title: "Pipeline by stage", category: "Pipeline", icon: Target, w: 2, h: 3, perm: "pipeline.read", settings: pipelineSettings, Component: PipelineW },
  { type: "chart_chapters", title: "By chapter", category: "People", icon: MapPin, w: 2, h: 3, settings: chapterSettings, Component: ChaptersW },
  { type: "chart_memberships", title: "Membership mix", category: "People", icon: IdCard, w: 2, h: 3, perm: "memberships.read", settings: membershipSettings, Component: MembershipW },
  { type: "chart_volunteer_hours", title: "Volunteering", category: "People", icon: HandHeart, w: 2, h: 3, perm: "volunteers.read", settings: volSettings, Component: VolunteerW },
  { type: "chart_email", title: "Email engagement", category: "Comms", icon: Mail, w: 2, h: 3, perm: "comms.read", settings: emailSettings, Component: EmailW },

  // lists (configurable limit)
  { type: "list_activity", title: "Recent activity", category: "Activity", icon: ActivityIcon, w: 2, h: 4, settings: [limitSetting(20)], Component: ActivityW },
  { type: "list_my_tasks", title: "My tasks", category: "Activity", icon: CheckSquare, w: 1, h: 4, settings: [limitSetting(10)], Component: MyTasksW },
  { type: "list_campaigns", title: "Campaign progress", category: "Fundraising", icon: Target, w: 2, h: 4, perm: "donations.read", settings: [limitSetting(6)], Component: CampaignsW },
  { type: "list_lybunt", title: "Lapsed donors (LYBUNT)", category: "Fundraising", icon: HeartPulse, w: 1, h: 4, perm: "donations.read", settings: [limitSetting(10)], Component: LybuntW },
  { type: "list_grant_deadlines", title: "Grant deadlines", category: "Fundraising", icon: CalendarClock, w: 1, h: 4, perm: "grants.read", settings: [limitSetting(8)], Component: GrantDeadlinesW },
];

export const WIDGET_MAP: Record<string, WidgetDef> = Object.fromEntries(WIDGETS.map((w) => [w.type, w]));
export const CATEGORIES: readonly Cat[] = ["Fundraising", "Pipeline", "People", "Comms", "Activity"] as const;

export const DEFAULT_LAYOUT: DashWidget[] = [
  "kpi_raised_ytd", "kpi_raised_30d", "kpi_active_members", "kpi_recurring", "kpi_upcoming_events", "kpi_contacts",
  "chart_giving_trend", "chart_by_fund", "list_my_tasks", "list_campaigns", "list_activity",
].map((type) => { const def = WIDGET_MAP[type]; return { id: type, type, w: def.w, h: def.h }; });
