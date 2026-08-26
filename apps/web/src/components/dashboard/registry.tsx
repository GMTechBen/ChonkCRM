import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  DollarSign, TrendingUp, Users, IdCard, Repeat, Calendar, CheckSquare, Target, Briefcase,
  HandCoins, Award, HeartPulse, HandHeart, PiggyBank, Mail, MapPin, Activity as ActivityIcon,
  CalendarClock,
} from "lucide-react";
import { api, money, type DashWidget, type DashboardStats } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AreaMini, BarMini, Donut } from "@/components/charts";
import { cn } from "@/lib/utils";

type Cat = "Fundraising" | "Pipeline" | "People" | "Comms" | "Activity";
export interface WidgetDef {
  type: string;
  title: string;
  category: Cat;
  icon: React.ComponentType<{ className?: string }>;
  w: number; // default col span 1..4
  h: number; // default row span (rows are ~6rem)
  perm?: string;
  Component: React.FC;
}

export function hasPerm(perms: string[] | undefined, needed?: string) {
  if (!needed) return true;
  if (!perms) return false;
  if (perms.includes("*") || perms.includes(needed)) return true;
  const mod = needed.split(".")[0];
  return perms.includes(`${mod}.*`);
}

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
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        {to && <Link to={to} className="text-xs text-muted-foreground hover:text-primary">View →</Link>}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 pt-2">{children}</CardContent>
    </Card>
  );
}
const k = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`);

// ---- KPI widgets (share query keys so each endpoint is fetched once) ----
function useDash() { return useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard }); }
function kpi(label: string, icon: WidgetDef["icon"], accent: string, use: () => string): React.FC {
  return function W() { return <KpiCard label={label} value={use()} icon={icon} accent={accent} />; };
}
const dashVal = (pick: (d: DashboardStats) => string) => () => {
  const q = useDash();
  return q.data ? pick(q.data) : "…";
};

// ---- registry ----
export const WIDGETS: WidgetDef[] = [
  // Fundraising KPIs
  { type: "kpi_raised_ytd", title: "Raised YTD", category: "Fundraising", icon: DollarSign, w: 1, h: 1, perm: "donations.read",
    Component: kpi("Raised YTD", DollarSign, "text-emerald-600", dashVal((d) => money(d.raised_ytd_cents))) },
  { type: "kpi_raised_30d", title: "Raised (30 days)", category: "Fundraising", icon: TrendingUp, w: 1, h: 1, perm: "donations.read",
    Component: kpi("Last 30 days", TrendingUp, "text-emerald-600", dashVal((d) => money(d.raised_30d_cents))) },
  { type: "kpi_donors_30d", title: "New donors (30d)", category: "Fundraising", icon: Users, w: 1, h: 1, perm: "donations.read",
    Component: kpi("New donors (30d)", Users, "text-primary", dashVal((d) => String(d.donors_30d))) },
  { type: "kpi_recurring", title: "Recurring / month", category: "Fundraising", icon: Repeat, w: 1, h: 1, perm: "donations.read",
    Component: kpi("Recurring / mo", Repeat, "text-blue-600", dashVal((d) => money(d.recurring_monthly_cents))) },
  { type: "kpi_active_members", title: "Active members", category: "People", icon: IdCard, w: 1, h: 1,
    Component: kpi("Active members", IdCard, "text-primary", dashVal((d) => String(d.active_members))) },
  { type: "kpi_contacts", title: "Total contacts", category: "People", icon: Users, w: 1, h: 1,
    Component: kpi("Total contacts", Users, "text-primary", dashVal((d) => String(d.total_contacts))) },
  { type: "kpi_upcoming_events", title: "Upcoming events", category: "People", icon: Calendar, w: 1, h: 1,
    Component: kpi("Upcoming events", Calendar, "text-amber-600", dashVal((d) => String(d.upcoming_events))) },
  { type: "kpi_open_tasks", title: "My open tasks", category: "Activity", icon: CheckSquare, w: 1, h: 1,
    Component: function W() { const q = useQuery({ queryKey: ["task-counts"], queryFn: api.tasks.myCounts }); return <KpiCard label="My open tasks" value={q.data ? String(q.data.open) : "…"} sub={q.data ? `${q.data.overdue} overdue` : undefined} icon={CheckSquare} accent="text-primary" />; } },
  { type: "kpi_pipeline", title: "Weighted pipeline", category: "Pipeline", icon: Target, w: 1, h: 1, perm: "pipeline.read",
    Component: function W() { const q = useQuery({ queryKey: ["pipeline-summary"], queryFn: api.pipeline.summary }); return <KpiCard label="Weighted pipeline" value={q.data ? money(q.data.weighted_cents) : "…"} sub={q.data ? `${q.data.open_count} open` : undefined} icon={Target} accent="text-emerald-600" />; } },
  { type: "kpi_open_cases", title: "Open cases", category: "People", icon: Briefcase, w: 1, h: 1, perm: "cases.read",
    Component: function W() { const q = useQuery({ queryKey: ["case-stats"], queryFn: api.cases.stats }); return <KpiCard label="Open cases" value={q.data ? String(q.data.open) : "…"} icon={Briefcase} accent="text-amber-600" />; } },
  { type: "kpi_pledges", title: "Pledges outstanding", category: "Fundraising", icon: HandCoins, w: 1, h: 1, perm: "pledges.read",
    Component: function W() { const q = useQuery({ queryKey: ["pledge-stats"], queryFn: api.pledges.stats }); return <KpiCard label="Pledges outstanding" value={q.data ? money(q.data.outstanding_cents) : "…"} icon={HandCoins} accent="text-blue-600" />; } },
  { type: "kpi_grants", title: "Grants awarded", category: "Fundraising", icon: Award, w: 1, h: 1, perm: "grants.read",
    Component: function W() { const q = useQuery({ queryKey: ["grant-stats"], queryFn: api.grants.stats }); return <KpiCard label="Grants awarded" value={q.data ? money(q.data.total_awarded_cents) : "…"} icon={Award} accent="text-emerald-600" />; } },
  { type: "kpi_retention", title: "Donor retention", category: "Fundraising", icon: HeartPulse, w: 1, h: 1, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["retention"], queryFn: api.reports.retention }); return <KpiCard label="Donor retention" value={q.data ? `${q.data.retention_rate.toFixed(0)}%` : "…"} sub={q.data ? `${q.data.lybunt_count} LYBUNT` : undefined} icon={HeartPulse} accent="text-primary" />; } },
  { type: "kpi_volunteer_hours", title: "Volunteer hours", category: "People", icon: HandHeart, w: 1, h: 1, perm: "volunteers.read",
    Component: function W() { const q = useQuery({ queryKey: ["volunteer-stats"], queryFn: api.reports.volunteerStats }); return <KpiCard label="Volunteer hours" value={q.data ? String(Math.round(q.data.total_hours)) : "…"} sub={q.data ? `${q.data.active_volunteers} active` : undefined} icon={HandHeart} accent="text-amber-600" />; } },

  // Charts
  { type: "chart_giving_trend", title: "Giving trend", category: "Fundraising", icon: TrendingUp, w: 2, h: 3, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["giving-trend"], queryFn: () => api.reports.givingTrend(12) }); const data = (q.data ?? []).map((t) => ({ month: t.month.slice(5), dollars: t.cents / 100 })); return <Frame title="Giving trend (12 mo)" to="/reports"><AreaMini data={data} xKey="month" yKey="dollars" height={190} fmt={k} /></Frame>; } },
  { type: "chart_by_fund", title: "Giving by fund", category: "Fundraising", icon: PiggyBank, w: 2, h: 3, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["giving-summary"], queryFn: api.reports.givingSummary }); const data = (q.data?.by_fund ?? []).slice(0, 6).map((b) => ({ name: b.label, dollars: b.cents / 100 })); return <Frame title="Giving by fund"><BarMini data={data} xKey="name" yKey="dollars" horizontal height={190} fmt={k} /></Frame>; } },
  { type: "chart_by_campaign", title: "Giving by campaign", category: "Fundraising", icon: Target, w: 2, h: 3, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["giving-summary"], queryFn: api.reports.givingSummary }); const data = (q.data?.by_campaign ?? []).slice(0, 6).map((b) => ({ name: b.label, dollars: b.cents / 100 })); return <Frame title="Giving by campaign"><BarMini data={data} xKey="name" yKey="dollars" horizontal height={190} fmt={k} colorOffset={2} /></Frame>; } },
  { type: "chart_pipeline", title: "Pipeline by stage", category: "Pipeline", icon: Target, w: 2, h: 3, perm: "pipeline.read",
    Component: function W() { const q = useQuery({ queryKey: ["pipeline-summary"], queryFn: api.pipeline.summary }); const data = (q.data?.by_stage ?? []).map((s) => ({ name: s.label, dollars: s.weighted_cents / 100 })); return <Frame title="Pipeline by stage (weighted)" to="/pipeline"><BarMini data={data} xKey="name" yKey="dollars" horizontal height={190} fmt={k} colorOffset={1} /></Frame>; } },
  { type: "chart_chapters", title: "Revenue by chapter", category: "People", icon: MapPin, w: 2, h: 3,
    Component: function W() { const q = useQuery({ queryKey: ["chapter-stats"], queryFn: api.reports.chapters }); const data = [...(q.data ?? [])].sort((a, b) => b.revenue_cents - a.revenue_cents).slice(0, 8).map((c) => ({ name: c.name, dollars: c.revenue_cents / 100 })); return <Frame title="Revenue by chapter" to="/chapters"><BarMini data={data} xKey="name" yKey="dollars" horizontal height={190} fmt={k} /></Frame>; } },
  { type: "chart_memberships", title: "Membership mix", category: "People", icon: IdCard, w: 2, h: 3, perm: "memberships.read",
    Component: function W() { const q = useQuery({ queryKey: ["membership-counts"], queryFn: api.memberships.counts }); const data = Object.entries(q.data ?? {}).map(([name, value]) => ({ name, value })); return <Frame title="Membership mix"><Donut data={data} height={190} /></Frame>; } },
  { type: "chart_volunteer_hours", title: "Volunteer hours by month", category: "People", icon: HandHeart, w: 2, h: 3, perm: "volunteers.read",
    Component: function W() { const q = useQuery({ queryKey: ["volunteer-stats"], queryFn: api.reports.volunteerStats }); const data = (q.data?.hours_by_month ?? []).map((m) => ({ month: m.month.slice(5), hours: m.hours })); return <Frame title="Volunteer hours by month" to="/volunteers"><AreaMini data={data} xKey="month" yKey="hours" height={190} fmt={(v) => `${Math.round(v)}h`} /></Frame>; } },
  { type: "chart_email", title: "Email engagement", category: "Comms", icon: Mail, w: 2, h: 3, perm: "comms.read",
    Component: function W() { const q = useQuery({ queryKey: ["email-analytics"], queryFn: api.comms.analytics }); const d = q.data; const data = (d?.timeline ?? []).map((t) => ({ day: t.day.slice(5), opened: t.opened })); return <Frame title="Email engagement" to="/comms/analytics">{d && <div className="mb-2 flex gap-6 text-sm"><span><span className="font-semibold text-emerald-600">{d.open_rate.toFixed(0)}%</span> open</span><span><span className="font-semibold text-blue-600">{d.click_rate.toFixed(0)}%</span> click</span><span className="text-muted-foreground">{d.total_sent} sent</span></div>}<AreaMini data={data} xKey="day" yKey="opened" height={140} /></Frame>; } },

  // Lists / feeds
  { type: "list_activity", title: "Recent activity", category: "Activity", icon: ActivityIcon, w: 2, h: 4,
    Component: function W() { const q = useQuery({ queryKey: ["recent-activity"], queryFn: () => api.reports.activities(20) }); return <Frame title="Recent activity"><div className="space-y-2 overflow-y-auto pr-1" style={{ maxHeight: "100%" }}>{(q.data ?? []).map((a) => (<Link key={a.id} to={`/contacts/${a.contact_id}`} className="flex items-center justify-between gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent/50"><span className="min-w-0 truncate"><span className="font-medium">{a.contact_name}</span> <span className="text-muted-foreground">{a.subject || a.type}</span></span><span className="shrink-0 text-xs text-muted-foreground">{new Date(a.occurred_at).toLocaleDateString()}</span></Link>))}{q.data?.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No recent activity.</p>}</div></Frame>; } },
  { type: "list_my_tasks", title: "My tasks", category: "Activity", icon: CheckSquare, w: 1, h: 4,
    Component: function W() { const q = useQuery({ queryKey: ["tasks", "mine"], queryFn: () => api.tasks.list("mine=true") }); return <Frame title="My tasks" to="/tasks"><div className="space-y-1.5 overflow-y-auto">{(q.data ?? []).slice(0, 10).map((t) => (<div key={t.id} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate">{t.title}</span>{t.due_date && <span className="shrink-0 text-xs text-muted-foreground">{new Date(t.due_date).toLocaleDateString()}</span>}</div>))}{q.data?.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No open tasks 🎉</p>}</div></Frame>; } },
  { type: "list_campaigns", title: "Campaign progress", category: "Fundraising", icon: Target, w: 2, h: 4, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns }); const rows = (q.data ?? []).filter((c) => c.goal_cents > 0).slice(0, 6); return <Frame title="Campaign progress"><div className="space-y-3">{rows.map((c) => { const pct = Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100)); return (<div key={c.id}><div className="mb-1 flex items-center justify-between text-sm"><Link to={`/campaigns/${c.id}`} className="truncate font-medium hover:text-primary">{c.name}</Link><span className="shrink-0 text-muted-foreground">{money(c.raised_cents)} / {money(c.goal_cents)}</span></div><div className="h-2 w-full rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} /></div></div>); })}{rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No campaigns with goals.</p>}</div></Frame>; } },
  { type: "list_lybunt", title: "Lapsed donors (LYBUNT)", category: "Fundraising", icon: HeartPulse, w: 1, h: 4, perm: "donations.read",
    Component: function W() { const q = useQuery({ queryKey: ["retention"], queryFn: api.reports.retention }); return <Frame title="Lapsed donors (LYBUNT)"><div className="space-y-1.5 overflow-y-auto">{(q.data?.lybunt ?? []).slice(0, 10).map((l) => (<Link key={l.contact_id} to={`/contacts/${l.contact_id}`} className="flex items-center justify-between gap-2 text-sm hover:text-primary"><span className="min-w-0 truncate">{l.display_name}</span><span className="shrink-0 text-xs text-muted-foreground">{money(l.lifetime_cents)}</span></Link>))}{(q.data?.lybunt?.length ?? 0) === 0 && <p className="py-6 text-center text-sm text-muted-foreground">None 🎉</p>}</div></Frame>; } },
  { type: "list_grant_deadlines", title: "Grant deadlines", category: "Fundraising", icon: CalendarClock, w: 1, h: 4, perm: "grants.read",
    Component: function W() { const q = useQuery({ queryKey: ["grant-stats"], queryFn: api.grants.stats }); return <Frame title="Grant deadlines" to="/grants"><div className="space-y-1.5 overflow-y-auto">{(q.data?.upcoming_deadlines ?? []).slice(0, 8).map((g) => (<Link key={g.id} to={`/grants/${g.id}`} className="flex items-center justify-between gap-2 text-sm hover:text-primary"><span className="min-w-0 truncate">{g.name}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(g.due_date).toLocaleDateString()}</span></Link>))}{(q.data?.upcoming_deadlines?.length ?? 0) === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No upcoming deadlines.</p>}</div></Frame>; } },
];

export const WIDGET_MAP: Record<string, WidgetDef> = Object.fromEntries(WIDGETS.map((w) => [w.type, w]));
export const CATEGORIES: readonly Cat[] = ["Fundraising", "Pipeline", "People", "Comms", "Activity"] as const;

// Default layout for users who haven't customized (mirrors the classic dashboard).
export const DEFAULT_LAYOUT: DashWidget[] = [
  "kpi_raised_ytd", "kpi_raised_30d", "kpi_active_members", "kpi_recurring", "kpi_upcoming_events", "kpi_contacts",
  "chart_giving_trend", "chart_by_fund", "list_my_tasks", "list_campaigns", "list_activity",
].map((type) => { const def = WIDGET_MAP[type]; return { id: type, type, w: def.w, h: def.h }; });
