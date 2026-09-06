import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { api, money, type OrderRow, type Campaign, type Fund, type RecurringPlan, type RecurringUpdate, type MatchingGift } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { AreaMini } from "@/components/charts";
import { DollarSign, HandCoins, Repeat, TrendingUp } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { giftVariant, initials, prettify } from "@/lib/status";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { toast } from "@/components/ui/sonner";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

export function Fundraising() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "gifts";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["dashboard", 30], queryFn: () => api.reports.dashboard() });
  const trend = useQuery({ queryKey: ["giving-trend"], queryFn: () => api.reports.givingTrend(12) });
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.fundraising.recentOrders(200) });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.fundraising.summary });
  const pages = useQuery({ queryKey: ["donation-pages"], queryFn: api.fundraising.donationPages });
  const recurring = useQuery({ queryKey: ["recurring", "all"], queryFn: () => api.fundraising.recurring("all") });
  const [managePlan, setManagePlan] = useState<RecurringPlan | null>(null);
  const [fundEdit, setFundEdit] = useState<Fund | "new" | null>(null);

  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const createPage = useMutation({
    mutationFn: () => api.fundraising.createDonationPage({ slug, title }),
    onSuccess: (p) => { setSlug(""); setTitle(""); qc.invalidateQueries({ queryKey: ["donation-pages"] }); toast.success("Donation page created"); navigate(`/donation-pages/${p.id}`); },
  });
  const deletePage = useMutation({
    mutationFn: (id: string) => api.fundraising.deleteDonationPage(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["donation-pages"] }); toast.success("Page deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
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
    {
      accessorKey: "contact_name", header: "Donor",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px] font-medium">{initials(row.original.contact_name)}</AvatarFallback></Avatar>
          <span className="font-medium">{row.original.contact_name}</span>
        </div>
      ),
    },
    { accessorKey: "total_cents", header: "Amount", cell: ({ row }) => <span className="font-medium tabular-nums">{money(row.original.total_cents, row.original.currency)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={giftVariant(row.original.status)} dot>{prettify(row.original.status)}</Badge> },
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

  const recurStatusVariant: Record<string, "success" | "warning" | "muted" | "destructive"> = {
    active: "success", paused: "warning", cancelled: "muted", failed: "destructive", completed: "muted",
  };
  const recurringCols = useMemo<ColumnDef<RecurringPlan, unknown>[]>(() => [
    {
      accessorKey: "contact_name", header: "Donor",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px] font-medium">{initials(row.original.contact_name ?? "")}</AvatarFallback></Avatar>
          <span className="font-medium">{row.original.contact_name}</span>
        </div>
      ),
    },
    { accessorKey: "amount_cents", header: "Amount", cell: ({ row }) => <span className="font-medium tabular-nums">{money(row.original.amount_cents, row.original.currency)}/{row.original.frequency}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={recurStatusVariant[row.original.status] ?? "muted"} dot>{prettify(row.original.status)}</Badge> },
    { accessorKey: "processor", header: "Processor", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.processor}</span> },
    { accessorKey: "next_run_at", header: "Next charge", cell: ({ row }) => <span className="text-muted-foreground">{row.original.next_run_at ? new Date(row.original.next_run_at).toLocaleDateString() : "—"}</span> },
    { id: "gifts", header: "Gifts", cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.original.installments_done}{row.original.installments_total > 0 ? `/${row.original.installments_total}` : ""}</span> },
  ], []);

  const [giftFilters, setGiftFilters] = useState<ActiveFilter[]>([]);
  const giftFilterFields = useMemo<FilterField<OrderRow>[]>(() => {
    const statuses = new Set<string>();
    for (const o of orders.data ?? []) if (o.status) statuses.add(o.status);
    return [{ key: "status", label: "Status", options: [...statuses].map((s) => ({ value: s, label: prettify(s) })), getValue: (o) => o.status }];
  }, [orders.data]);
  const filteredOrders = useMemo(() => applyFilters(orders.data ?? [], giftFilters, giftFilterFields), [orders.data, giftFilters, giftFilterFields]);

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
          <TabsTrigger value="recurring">Recurring</TabsTrigger>
          <TabsTrigger value="matching">Matching</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
          <TabsTrigger value="funds">Funds</TabsTrigger>
          <TabsTrigger value="pages">Donation Forms</TabsTrigger>
        </TabsList>

        <TabsContent value="gifts">
          <FilterBar fields={giftFilterFields} filters={giftFilters} onChange={setGiftFilters} />
          <DataTable columns={giftCols} tableKey="fund-gifts" data={filteredOrders} loading={orders.isLoading}
            onRowClick={(o) => navigate(`/orders/${o.id}`)} searchPlaceholder="Search gifts…" emptyMessage="No gifts yet." />
        </TabsContent>

        <TabsContent value="recurring">
          <DataTable columns={recurringCols} tableKey="fund-recurring" data={recurring.data ?? []} loading={recurring.isLoading}
            onRowClick={(p) => setManagePlan(p)} searchPlaceholder="Search sustainers…"
            emptyMessage="No recurring plans yet." />
        </TabsContent>

        <TabsContent value="matching">
          <MatchingGiftsTab />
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
            onRowClick={(f) => setFundEdit(f)} searchPlaceholder="Search funds…" emptyMessage="No funds yet."
            toolbar={<Button className="ml-auto" onClick={() => setFundEdit("new")}><Plus className="h-4 w-4" /> New fund</Button>} />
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
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">/{p.slug}</span>
                          <button onClick={() => { if (confirm(`Delete "${p.title}"?`)) deletePage.mutate(p.id); }} className="text-muted-foreground hover:text-destructive" title="Delete page"><Plus className="h-3.5 w-3.5 rotate-45" /></button>
                        </div>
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

      {managePlan && <RecurringManageDialog plan={managePlan} onClose={() => setManagePlan(null)} />}
      {fundEdit && <FundDialog fund={fundEdit === "new" ? null : fundEdit} onClose={() => setFundEdit(null)} />}
    </Layout>
  );
}

function FundDialog({ fund, onClose }: { fund: Fund | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(fund?.name ?? "");
  const [code, setCode] = useState(fund?.code ?? "");
  const [glCode, setGlCode] = useState(fund?.gl_code ?? "");
  const [deductible, setDeductible] = useState(fund?.is_deductible ?? true);
  const [active, setActive] = useState(fund?.is_active ?? true);
  const save = useMutation({
    mutationFn: () => {
      const body = { name, code: code || undefined, gl_code: glCode || undefined, is_deductible: deductible };
      return fund ? api.fundraising.updateFund(fund.id, { ...body, is_active: active }) : api.fundraising.createFund(body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["funds"] }); onClose(); toast.success(fund ? "Fund updated" : "Fund created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{fund ? "Edit fund" : "New fund"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Trail Fund" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Code</Label><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="TRAIL" /></div>
            <div className="space-y-1.5"><Label>GL code</Label><Input value={glCode} onChange={(e) => setGlCode(e.target.value)} placeholder="4000" /></div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={deductible} onChange={(e) => setDeductible(e.target.checked)} /> Tax-deductible</label>
            {fund && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!name || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : fund ? "Save changes" : "Create fund"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RecurringManageDialog({ plan, onClose }: { plan: RecurringPlan; onClose: () => void }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState((plan.amount_cents / 100).toString());
  const save = useMutation({
    mutationFn: (body: RecurringUpdate) => api.fundraising.updateRecurring(plan.id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring", "all"] });
      qc.invalidateQueries({ queryKey: ["dashboard", 30] });
      onClose();
      toast.success("Plan updated");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const changeAmount = () => {
    const cents = Math.round(parseFloat(amount || "0") * 100);
    if (cents <= 0) { toast.error("Amount must be positive"); return; }
    save.mutate({ amount_cents: cents });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Manage recurring plan</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <div className="font-medium">{plan.contact_name}</div>
            <div className="text-muted-foreground">{money(plan.amount_cents, plan.currency)}/{plan.frequency} · <span className="capitalize">{plan.status}</span> · {plan.processor}</div>
            {plan.next_run_at && <div className="text-muted-foreground">Next charge {new Date(plan.next_run_at).toLocaleDateString()}</div>}
          </div>

          <div className="space-y-1.5">
            <Label>Change amount ($)</Label>
            <div className="flex gap-2">
              <Input type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Button variant="outline" disabled={save.isPending} onClick={changeAmount}>Update</Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Status</Label>
            <div className="flex flex-wrap gap-2">
              {plan.status !== "active" && <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate({ status: "active" })}>Resume</Button>}
              {plan.status === "active" && <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate({ status: "paused" })}>Pause</Button>}
              {plan.status !== "cancelled" && <Button variant="destructive" size="sm" disabled={save.isPending} onClick={() => save.mutate({ status: "cancelled" })}>Cancel plan</Button>}
            </div>
            {plan.processor !== "manual" && <p className="text-xs text-muted-foreground">This plan is billed via {plan.processor}. Changes apply to OpenCRM scheduling.</p>}
          </div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const MG_VARIANT: Record<string, "success" | "warning" | "muted" | "info"> = { received: "success", pending: "warning", requested: "info", declined: "muted" };

function MatchingGiftsTab() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("all");
  const q = useQuery({ queryKey: ["matching-gifts", status], queryFn: () => api.fundraising.matchingGifts(status) });
  const update = useMutation({
    mutationFn: (v: { id: string; status: string }) => api.fundraising.updateMatchingGift(v.id, { status: v.status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["matching-gifts"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const cols = useMemo<ColumnDef<MatchingGift, unknown>[]>(() => [
    { accessorKey: "donor_name", header: "Donor", cell: ({ row }) => <span className="font-medium">{row.original.donor_name || "—"}</span> },
    { accessorKey: "employer_name", header: "Employer", cell: ({ row }) => <span className="text-muted-foreground">{row.original.employer_name || "—"}</span> },
    { accessorKey: "amount_cents", header: "Match", cell: ({ row }) => <span className="font-medium tabular-nums">{money(row.original.amount_cents)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={MG_VARIANT[row.original.status] ?? "muted"} dot>{row.original.status}</Badge> },
    {
      id: "actions", header: "", cell: ({ row }) => {
        const m = row.original;
        if (m.status === "received" || m.status === "declined") return null;
        return (
          <div className="flex justify-end gap-1">
            {m.status === "pending" && <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: m.id, status: "requested" })}>Request</Button>}
            <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: m.id, status: "received" })}>Mark received</Button>
          </div>
        );
      },
    },
  ], [update]);
  const pending = (q.data ?? []).filter((m) => m.status === "pending" || m.status === "requested");
  const pendingCents = pending.reduce((s, m) => s + m.amount_cents, 0);
  const receivedCents = (q.data ?? []).filter((m) => m.status === "received").reduce((s, m) => s + m.amount_cents, 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiTile label="Outstanding matches" value={money(pendingCents)} sub={`${pending.length} open`} icon={Repeat} accent="text-amber-600" />
        <KpiTile label="Received" value={money(receivedCents)} icon={DollarSign} accent="text-emerald-600" />
        <KpiTile label="Total tracked" value={String((q.data ?? []).length)} icon={HandCoins} />
      </div>
      <div className="flex gap-2">
        {["all", "pending", "requested", "received", "declined"].map((s) => (
          <Button key={s} size="sm" variant={status === s ? "default" : "outline"} className="capitalize" onClick={() => setStatus(s)}>{s}</Button>
        ))}
      </div>
      <DataTable columns={cols} tableKey="matching-gifts" data={q.data ?? []} loading={q.isLoading}
        searchPlaceholder="Search matches…" emptyMessage="No matching gifts tracked yet." />
    </div>
  );
}
