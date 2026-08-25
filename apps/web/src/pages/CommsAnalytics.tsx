import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, Legend,
} from "recharts";
import { Mail, MailOpen, MousePointerClick, ShieldAlert, Link2 } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const pct = (n: number) => `${(n ?? 0).toFixed(1)}%`;
const tt = { contentStyle: { borderRadius: 8, border: "1px solid var(--border)", fontSize: 12, background: "var(--popover)", color: "var(--popover-foreground)" } };

export function CommsAnalytics() {
  const a = useQuery({ queryKey: ["email-analytics"], queryFn: api.comms.analytics });
  const d = a.data;
  const timeline = (d?.timeline ?? []).map((t) => ({ day: t.day.slice(5), Sent: t.sent, Opened: t.opened, Clicked: t.clicked }));
  const maxLink = Math.max(1, ...(d?.top_links ?? []).map((l) => l.clicks));

  return (
    <Layout>
      <PageHeader title="Email Analytics" description="Opens, clicks, and engagement across all sends" />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Emails sent" value={String(d?.total_sent ?? 0)} icon={Mail} />
        <KpiTile label="Open rate" value={pct(d?.open_rate ?? 0)} sub={`${d?.opened ?? 0} opened`} icon={MailOpen} accent="text-emerald-600" />
        <KpiTile label="Click rate" value={pct(d?.click_rate ?? 0)} sub={`${d?.clicked ?? 0} clicked`} icon={MousePointerClick} accent="text-blue-600" />
        <KpiTile label="Suppressed / failed" value={String((d?.suppressed ?? 0) + (d?.failed ?? 0))} sub={`${d?.suppressed ?? 0} suppressed`} icon={ShieldAlert} accent="text-amber-600" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Engagement over time</CardTitle><CardDescription>Sent, opened, and clicked — last 30 days</CardDescription></CardHeader>
          <CardContent>
            {timeline.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">No sends in the last 30 days.</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={timeline} margin={{ left: 4, right: 8, top: 4 }}>
                  <defs>
                    {["Sent", "Opened", "Clicked"].map((k, i) => (
                      <linearGradient key={k} id={`ga-${k}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={`var(--chart-${i + 1})`} stopOpacity={0.3} />
                        <stop offset="95%" stopColor={`var(--chart-${i + 1})`} stopOpacity={0} />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" width={32} />
                  <RTooltip {...tt} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area type="monotone" dataKey="Sent" stroke="var(--chart-1)" strokeWidth={2} fill="url(#ga-Sent)" />
                  <Area type="monotone" dataKey="Opened" stroke="var(--chart-2)" strokeWidth={2} fill="url(#ga-Opened)" />
                  <Area type="monotone" dataKey="Clicked" stroke="var(--chart-3)" strokeWidth={2} fill="url(#ga-Clicked)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Link2 className="h-4 w-4" /> Top links</CardTitle><CardDescription>Most-clicked destinations</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {(d?.top_links ?? []).length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No clicks recorded yet.</p>}
            {(d?.top_links ?? []).map((l) => (
              <div key={l.url}>
                <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                  <span className="truncate text-muted-foreground" title={l.url}>{l.url.replace(/^https?:\/\//, "")}</span>
                  <span className="shrink-0 font-medium">{l.clicks}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${(l.clicks / maxLink) * 100}%` }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle>By template</CardTitle><CardDescription>Performance of each message template</CardDescription></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Template</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Opened</TableHead>
                <TableHead className="text-right">Open rate</TableHead>
                <TableHead className="text-right">Clicked</TableHead>
                <TableHead className="text-right">Click rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(d?.by_template ?? []).map((t) => (
                <TableRow key={t.template_id || t.name}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell className="text-right">{t.sent}</TableCell>
                  <TableCell className="text-right">{t.opened}</TableCell>
                  <TableCell className="text-right font-medium text-emerald-600">{pct(t.open_rate)}</TableCell>
                  <TableCell className="text-right">{t.clicked}</TableCell>
                  <TableCell className="text-right font-medium text-blue-600">{pct(t.click_rate)}</TableCell>
                </TableRow>
              ))}
              {(d?.by_template ?? []).length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No sends yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </Layout>
  );
}
