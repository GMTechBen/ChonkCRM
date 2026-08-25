import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip as RTooltip, CartesianGrid,
  BarChart, Bar, Cell,
} from "recharts";
import { DollarSign, Users, Repeat, Calendar, HandCoins, UserPlus } from "lucide-react";
import { api, money } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

const CHART = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function timeAgo(iso: string) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const units: [number, string][] = [[86400, "d"], [3600, "h"], [60, "m"]];
  for (const [sec, u] of units) if (s >= sec) return `${Math.floor(s / sec)}${u} ago`;
  return "just now";
}

export function Dashboard() {
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard });
  const trend = useQuery({ queryKey: ["giving-trend"], queryFn: () => api.reports.givingTrend(12) });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.reports.givingSummary });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const activity = useQuery({ queryKey: ["recent-activity"], queryFn: () => api.reports.activities(12) });
  const myTasks = useQuery({ queryKey: ["tasks", "mine"], queryFn: () => api.tasks.list("mine=true") });

  const s = stats.data;
  const trendData = (trend.data ?? []).map((p) => ({ month: p.month.slice(5), dollars: p.cents / 100 }));
  const fundData = (summary.data?.by_fund ?? []).slice(0, 6).map((b) => ({ name: b.label, dollars: b.cents / 100 }));
  const activeCampaigns = (campaigns.data ?? []).filter((c) => c.goal_cents > 0).slice(0, 4);

  return (
    <Layout>
      <PageHeader title="Dashboard" description="Your organization at a glance." />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {!s ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[92px]" />)
        ) : (
          <>
            <KpiTile label="Raised YTD" value={money(s.raised_ytd_cents)} icon={DollarSign} />
            <KpiTile label="Last 30 days" value={money(s.raised_30d_cents)} sub={`${s.gifts_30d} gifts · ${s.donors_30d} donors`} icon={HandCoins} />
            <KpiTile label="Active members" value={String(s.active_members)} icon={Users} accent="text-blue-600" />
            <KpiTile label="Recurring / mo" value={money(s.recurring_monthly_cents)} sub={`${s.active_recurring} active plans`} icon={Repeat} accent="text-emerald-600" />
            <KpiTile label="Upcoming events" value={String(s.upcoming_events)} icon={Calendar} accent="text-amber-600" />
            <KpiTile label="Total contacts" value={String(s.total_contacts)} icon={UserPlus} accent="text-violet-600" />
          </>
        )}
      </div>

      {/* Charts row */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Giving trend</CardTitle>
            <CardDescription>Completed gifts, last 12 months</CardDescription>
          </CardHeader>
          <CardContent>
            {trend.isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={trendData} margin={{ left: 4, right: 8, top: 4 }}>
                  <defs>
                    <linearGradient id="giving" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" width={44} />
                  <RTooltip formatter={(v: number) => money(v * 100)} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }} />
                  <Area type="monotone" dataKey="dollars" stroke="var(--chart-1)" strokeWidth={2} fill="url(#giving)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>By fund</CardTitle>
            <CardDescription>Where gifts are designated</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : fundData.length === 0 ? (
              <p className="text-sm text-muted-foreground">No gifts yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={fundData} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" width={90} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <RTooltip formatter={(v: number) => money(v * 100)} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }} />
                  <Bar dataKey="dollars" radius={[0, 4, 4, 0]}>
                    {fundData.map((_, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* My tasks */}
      <Card className="mt-6">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>My tasks</CardTitle>
          <Link to="/tasks" className="text-sm text-primary hover:underline">View all →</Link>
        </CardHeader>
        <CardContent>
          {myTasks.isLoading ? <Skeleton className="h-20 w-full" /> : (() => {
            const open = (myTasks.data ?? []).filter((t) => t.status === "open").slice(0, 6);
            if (open.length === 0) return <p className="text-sm text-muted-foreground">No open tasks 🎉</p>;
            const todayStr = new Date().toISOString().slice(0, 10);
            return (
              <ul className="divide-y">
                {open.map((t) => {
                  const overdue = t.due_date && t.due_date.slice(0, 10) < todayStr;
                  return (
                    <li key={t.id} className="flex items-center justify-between py-2 text-sm">
                      <div className="min-w-0">
                        <span className="font-medium">{t.title}</span>
                        {t.contact_id && <Link to={`/contacts/${t.contact_id}`} className="ml-2 text-xs text-primary hover:underline">{t.contact_name}</Link>}
                      </div>
                      {t.due_date && <Badge variant={overdue ? "destructive" : "muted"}>{new Date(t.due_date).toLocaleDateString()}</Badge>}
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </CardContent>
      </Card>

      {/* Campaigns + activity */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Campaign progress</CardTitle>
            <CardDescription>Active campaigns toward goal</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {campaigns.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : activeCampaigns.length === 0 ? (
              <p className="text-sm text-muted-foreground">No campaigns with goals yet.</p>
            ) : (
              activeCampaigns.map((c) => {
                const pct = Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100));
                return (
                  <div key={c.id}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-muted-foreground">{money(c.raised_cents)} / {money(c.goal_cents)}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{pct}% of goal</p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            {activity.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (activity.data?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No recent activity.</p>
            ) : (
              <ul className="space-y-3">
                {activity.data!.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <Link to={`/contacts/${a.contact_id}`} className="font-medium hover:underline">{a.contact_name}</Link>
                      <p className="truncate text-muted-foreground">{a.subject || a.type}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant="muted" className="capitalize">{a.type}</Badge>
                      <span className="text-[11px] text-muted-foreground">{timeAgo(a.occurred_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
