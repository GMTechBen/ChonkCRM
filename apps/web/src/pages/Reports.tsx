import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, CartesianGrid, Cell,
  PieChart, Pie, Legend, LineChart, Line,
} from "recharts";
import { Link } from "react-router-dom";
import { Download, TrendingDown, Repeat2 } from "lucide-react";
import { api, money } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const CHART = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export function Reports() {
  const trend = useQuery({ queryKey: ["giving-trend"], queryFn: () => api.reports.givingTrend(12) });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.reports.givingSummary });
  const counts = useQuery({ queryKey: ["membership-counts"], queryFn: api.memberships.counts });
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.fundraising.recentOrders(500) });
  const retention = useQuery({ queryKey: ["retention"], queryFn: api.reports.retention });

  const trendData = (trend.data ?? []).map((p) => ({ month: p.month.slice(5), dollars: p.cents / 100 }));
  const fundData = (summary.data?.by_fund ?? []).map((b) => ({ name: b.label, dollars: b.cents / 100 }));
  const campData = (summary.data?.by_campaign ?? []).map((b) => ({ name: b.label, dollars: b.cents / 100 }));
  const memberData = Object.entries(counts.data ?? {}).map(([name, value]) => ({ name, value }));

  const exportGiftsCsv = () => {
    const rows = orders.data ?? [];
    const header = "date,donor,status,amount\n";
    const body = rows.map((o) => `${o.created_at},"${o.contact_name}",${o.status},${(o.total_cents / 100).toFixed(2)}`).join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "gifts.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const tt = { contentStyle: { borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 } };

  return (
    <Layout>
      <PageHeader title="Reports" description="Giving, campaigns & membership analytics"
        actions={<Button variant="outline" onClick={exportGiftsCsv}><Download className="h-4 w-4" /> Export gifts CSV</Button>} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Giving trend</CardTitle><CardDescription>Completed gifts, 12 months</CardDescription></CardHeader>
          <CardContent>
            {trend.isLoading ? <Skeleton className="h-64 w-full" /> : (
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={trendData} margin={{ left: 4, right: 8, top: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" width={44} />
                  <RTooltip formatter={(v: number) => money(v * 100)} {...tt} />
                  <Line type="monotone" dataKey="dollars" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Members by type</CardTitle><CardDescription>Active memberships</CardDescription></CardHeader>
          <CardContent>
            {counts.isLoading ? <Skeleton className="h-64 w-full" /> : memberData.length === 0 ? (
              <p className="text-sm text-muted-foreground">No members yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={memberData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
                    {memberData.map((_, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}
                  </Pie>
                  <Legend />
                  <RTooltip {...tt} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>By fund</CardTitle></CardHeader>
          <CardContent>
            {summary.isLoading ? <Skeleton className="h-64 w-full" /> : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={fundData} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <RTooltip formatter={(v: number) => money(v * 100)} {...tt} />
                  <Bar dataKey="dollars" radius={[0, 4, 4, 0]}>{fundData.map((_, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}</Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>By campaign</CardTitle></CardHeader>
          <CardContent>
            {summary.isLoading ? <Skeleton className="h-64 w-full" /> : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={campData} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <RTooltip formatter={(v: number) => money(v * 100)} {...tt} />
                  <Bar dataKey="dollars" radius={[0, 4, 4, 0]}>{campData.map((_, i) => <Cell key={i} fill={CHART[(i + 2) % CHART.length]} />)}</Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Donor retention</h2>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <KpiTile label="Retention rate" value={retention.data ? `${Math.round(retention.data.retention_rate)}%` : "…"} sub={retention.data ? `${retention.data.retained_count}/${retention.data.last_year_donors} last-yr donors kept` : ""} icon={Repeat2} accent="text-emerald-600" />
        <KpiTile label="LYBUNT" value={retention.data ? String(retention.data.lybunt_count) : "…"} sub="gave last year, not this" icon={TrendingDown} accent="text-amber-600" />
        <KpiTile label="SYBUNT" value={retention.data ? String(retention.data.sybunt_count) : "…"} sub="gave a prior year, not this" icon={TrendingDown} accent="text-destructive" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {([["LYBUNT — win them back", retention.data?.lybunt], ["SYBUNT — lapsed donors", retention.data?.sybunt]] as const).map(([title, list]) => (
          <Card key={title}>
            <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle><CardDescription>Top by lifetime giving</CardDescription></CardHeader>
            <CardContent>
              {(list?.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">None 🎉</p> : (
                <ul className="divide-y">
                  {list!.slice(0, 8).map((dn) => (
                    <li key={dn.contact_id} className="flex items-center justify-between py-1.5 text-sm">
                      <Link to={`/contacts/${dn.contact_id}`} className="font-medium hover:underline">{dn.display_name}</Link>
                      <span className="text-muted-foreground">{money(dn.lifetime_cents)}{dn.last_gift ? ` · ${new Date(dn.last_gift).getFullYear()}` : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </Layout>
  );
}
