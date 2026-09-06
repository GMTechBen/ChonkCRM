import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link as RLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { Mail, MailOpen, MousePointerClick, ShieldAlert, Link2 } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { LineMini } from "@/components/charts";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const pct = (n: number) => `${(n ?? 0).toFixed(1)}%`;
const EMAIL_SERIES = [{ key: "Sent" }, { key: "Opened" }, { key: "Clicked" }];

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
              <>
                <LineMini data={timeline} xKey="day" series={EMAIL_SERIES} height={260} />
                <div className="mt-2 flex flex-wrap gap-4 text-xs">
                  {EMAIL_SERIES.map((s, i) => (
                    <span key={s.key} className="flex items-center gap-1.5 text-muted-foreground">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: `var(--chart-${i + 1})` }} />{s.key}
                    </span>
                  ))}
                </div>
              </>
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

      <SuppressionCard />
    </Layout>
  );
}

function SuppressionCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["suppression-list"], queryFn: api.comms.suppressionList });
  const rows = q.data ?? [];
  const variant: Record<string, "muted" | "warning" | "destructive"> = { do_not_email: "muted", unsubscribed: "warning", bounced: "destructive" };
  const resub = useMutation({
    mutationFn: (contactId: string) => api.contacts.resubscribe(contactId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppression-list"] }); toast.success("Re-subscribed"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Card className="mt-4">
      <CardHeader><CardTitle>Suppression list</CardTitle><CardDescription>Contacts who won't receive email — {rows.length} total</CardDescription></CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Contact</TableHead><TableHead>Email</TableHead><TableHead>Reason</TableHead><TableHead>Since</TableHead><TableHead></TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.slice(0, 100).map((r) => (
              <TableRow key={r.contact_id}>
                <TableCell><RLink to={`/contacts/${r.contact_id}`} className="font-medium text-primary hover:underline">{r.contact_name}</RLink></TableCell>
                <TableCell className="text-muted-foreground">{r.email || "—"}</TableCell>
                <TableCell><Badge variant={variant[r.reason] ?? "muted"} dot className="capitalize">{r.reason.replace("_", " ")}</Badge></TableCell>
                <TableCell className="text-muted-foreground">{r.at ? new Date(r.at).toLocaleDateString() : "—"}</TableCell>
                <TableCell className="text-right"><Button size="sm" variant="ghost" disabled={resub.isPending} onClick={() => resub.mutate(r.contact_id)}>Re-subscribe</Button></TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No suppressed contacts.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
