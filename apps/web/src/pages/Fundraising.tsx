import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { api, money, type OrderRow, type Campaign, type Fund } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { AreaMini } from "@/components/charts";
import { DollarSign, HandCoins, Repeat, TrendingUp } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { toast } from "@/components/ui/sonner";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const statusVariant: Record<string, "success" | "warning" | "muted" | "destructive"> = {
  completed: "success", pending: "warning", failed: "destructive", refunded: "muted", cancelled: "muted",
};

export function Fundraising() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "gifts";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard });
  const trend = useQuery({ queryKey: ["giving-trend"], queryFn: () => api.reports.givingTrend(12) });
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.fundraising.recentOrders(200) });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.fundraising.summary });
  const pages = useQuery({ queryKey: ["donation-pages"], queryFn: api.fundraising.donationPages });

  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const createPage = useMutation({
    mutationFn: () => api.fundraising.createDonationPage({ slug, title }),
    onSuccess: (p) => { setSlug(""); setTitle(""); qc.invalidateQueries({ queryKey: ["donation-pages"] }); toast.success("Donation page created"); navigate(`/donation-pages/${p.id}`); },
  });

  const [cname, setCname] = useState("");
  const [cgoal, setCgoal] = useState("");
  const [copen, setCopen] = useState(false);
  const createCampaign = useMutation({
    mutationFn: () => api.fundraising.createCampaign({ name: cname, goal_cents: Math.round(parseFloat(cgoal || "0") * 100) }),
    onSuccess: (c) => { setCname(""); setCgoal(""); setCopen(false); qc.invalidateQueries({ queryKey: ["campaigns"] }); navigate(`/campaigns/${c.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const giftCols = useMemo<ColumnDef<OrderRow, unknown>[]>(() => [
    { accessorKey: "contact_name", header: "Donor", cell: ({ row }) => <span className="font-medium">{row.original.contact_name}</span> },
    { accessorKey: "total_cents", header: "Amount", cell: ({ row }) => <span className="font-medium">{money(row.original.total_cents, row.original.currency)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "secondary"}>{row.original.status.replace("_", " ")}</Badge> },
    { accessorKey: "created_at", header: "Date", cell: ({ row }) => <span className="text-muted-foreground">{new Date(row.original.created_at).toLocaleDateString()}</span> },
  ], []);

  const campaignCols = useMemo<ColumnDef<Campaign, unknown>[]>(() => [
    { accessorKey: "name", header: "Campaign", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "raised_cents", header: "Raised", cell: ({ row }) => money(row.original.raised_cents) },
    { accessorKey: "goal_cents", header: "Goal", cell: ({ row }) => (row.original.goal_cents > 0 ? money(row.original.goal_cents) : "—") },
    {
      id: "pct", header: "Progress",
      cell: ({ row }) => {
        const c = row.original;
        const pct = c.goal_cents > 0 ? Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100)) : 0;
        return (
          <div className="flex items-center gap-2">
            <div className="h-2 w-24 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
            <span className="text-xs text-muted-foreground">{pct}%</span>
          </div>
        );
      },
    },
  ], []);

  const fundCols = useMemo<ColumnDef<Fund, unknown>[]>(() => [
    { accessorKey: "name", header: "Fund", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="text-muted-foreground">{row.original.code ?? "—"}</span> },
    { accessorKey: "is_deductible", header: "Deductible", cell: ({ row }) => <Badge variant={row.original.is_deductible ? "success" : "muted"}>{row.original.is_deductible ? "Yes" : "No"}</Badge> },
  ], []);

  return (
    <Layout>
      <PageHeader title="Fundraising" description="Gifts, campaigns, funds & donation forms" />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        {(() => {
          const s = stats.data;
          const avg = summary.data && summary.data.count > 0 ? Math.round(summary.data.total_cents / summary.data.count) : 0;
          return (
            <>
              <KpiTile label="Raised YTD" value={s ? money(s.raised_ytd_cents) : "…"} icon={DollarSign} />
              <KpiTile label="Last 30 days" value={s ? money(s.raised_30d_cents) : "…"} sub={s ? `${s.gifts_30d} gifts` : ""} icon={HandCoins} accent="text-emerald-600" />
              <KpiTile label="Recurring / mo" value={s ? money(s.recurring_monthly_cents) : "…"} sub={s ? `${s.active_recurring} plans` : ""} icon={Repeat} accent="text-blue-600" />
              <KpiTile label="Avg gift (12mo)" value={money(avg)} icon={TrendingUp} accent="text-violet-600" />
            </>
          );
        })()}
      </div>

      <Card className="mb-6">
        <CardHeader className="pb-2"><CardTitle className="text-sm">Giving trend</CardTitle><CardDescription>Completed gifts, last 12 months</CardDescription></CardHeader>
        <CardContent>
          <AreaMini height={200} xKey="month" yKey="dollars" fmt={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
            data={(trend.data ?? []).map((p) => ({ month: p.month.slice(5), dollars: p.cents / 100 }))} />
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="gifts">Gifts</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
          <TabsTrigger value="funds">Funds</TabsTrigger>
          <TabsTrigger value="pages">Donation Forms</TabsTrigger>
        </TabsList>

        <TabsContent value="gifts">
          <DataTable columns={giftCols} tableKey="fund-gifts" data={orders.data ?? []} loading={orders.isLoading}
            onRowClick={(o) => navigate(`/orders/${o.id}`)} searchPlaceholder="Search gifts…" emptyMessage="No gifts yet." />
        </TabsContent>

        <TabsContent value="campaigns">
          <DataTable columns={campaignCols} tableKey="fund-campaigns" data={campaigns.data ?? []} loading={campaigns.isLoading}
            onRowClick={(c) => navigate(`/campaigns/${c.id}`)} searchPlaceholder="Search campaigns…" emptyMessage="No campaigns yet."
            toolbar={
              <Dialog open={copen} onOpenChange={setCopen}>
                <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New campaign</Button></DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>New campaign</DialogTitle></DialogHeader>
                  <div className="space-y-3">
                    <div className="space-y-1.5"><Label>Name</Label><Input value={cname} onChange={(e) => setCname(e.target.value)} placeholder="2026 Trail Fund" /></div>
                    <div className="space-y-1.5"><Label>Goal ($)</Label><Input type="number" value={cgoal} onChange={(e) => setCgoal(e.target.value)} placeholder="50000" /></div>
                  </div>
                  <DialogFooter><Button disabled={!cname || createCampaign.isPending} onClick={() => createCampaign.mutate()}>Create & edit</Button></DialogFooter>
                </DialogContent>
              </Dialog>
            } />
        </TabsContent>

        <TabsContent value="funds">
          <DataTable columns={fundCols} tableKey="fund-funds" data={funds.data ?? []} loading={funds.isLoading}
            searchPlaceholder="Search funds…" emptyMessage="No funds yet." />
        </TabsContent>

        <TabsContent value="pages">
          <Card>
            <CardHeader><CardTitle>Embeddable donation pages</CardTitle></CardHeader>
            <CardContent>
              <div className="mb-4 flex flex-wrap items-end gap-2">
                <div><label className="mb-1 block text-xs text-muted-foreground">Slug</label>
                  <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="spring" className="w-32" /></div>
                <div className="flex-1"><label className="mb-1 block text-xs text-muted-foreground">Title</label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spring Appeal" /></div>
                <Button disabled={!slug || !title || createPage.isPending} onClick={() => createPage.mutate()}>Create</Button>
              </div>
              {pages.data?.length ? (
                <ul className="space-y-3">
                  {pages.data.map((p) => (
                    <li key={p.id} className="rounded-md border p-3">
                      <div className="flex items-center justify-between">
                        <button onClick={() => navigate(`/donation-pages/${p.id}`)} className="font-medium text-primary hover:underline">{p.title}</button>
                        <span className="text-xs text-muted-foreground">/{p.slug}</span>
                      </div>
                      <code className="mt-2 block overflow-x-auto rounded bg-foreground/90 p-2 text-xs text-background">
                        {`<div id="give"></div>\n<script src="${API_URL}/embed/opencrm-embed.js"></script>\n<script>OpenCRM.mountDonation('#give',{apiUrl:'${API_URL}',pageSlug:'${p.slug}'})</script>`}
                      </code>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No donation pages yet.</p>}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </Layout>
  );
}
