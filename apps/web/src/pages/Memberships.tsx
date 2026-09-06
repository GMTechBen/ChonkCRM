import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, IdCard, Repeat, Layers } from "lucide-react";
import { api, money, type MembershipType, type MembershipForm } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { Donut } from "@/components/charts";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import type { MembershipTypeInput } from "@/lib/api";

export function Memberships() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "types";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const forms = useQuery({ queryKey: ["membership-forms"], queryFn: api.membershipForms.list });
  const counts = useQuery({ queryKey: ["membership-counts"], queryFn: api.memberships.counts });
  const stats = useQuery({ queryKey: ["dashboard", 30], queryFn: () => api.reports.dashboard() });
  const donut = Object.entries(counts.data ?? {}).map(([name, value]) => ({ name, value })).filter((d) => d.value > 0);
  const activeTotal = donut.reduce((s, d) => s + d.value, 0);

  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [ftitle, setFtitle] = useState("");
  const createForm = useMutation({
    mutationFn: () => api.membershipForms.create({ slug, title: ftitle }),
    onSuccess: (f) => { setOpen(false); setSlug(""); setFtitle(""); qc.invalidateQueries({ queryKey: ["membership-forms"] }); navigate(`/membership-forms/${f.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const [tierEdit, setTierEdit] = useState<MembershipType | "new" | null>(null);

  const typeCols = useMemo<ColumnDef<MembershipType, unknown>[]>(() => [
    { accessorKey: "name", header: "Type", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "tier", header: "Tier", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.tier ?? "—"}</span> },
    { accessorKey: "price_cents", header: "Price", cell: ({ row }) => `${money(row.original.price_cents)}/${row.original.duration_unit}` },
    { id: "members", header: "Members", cell: ({ row }) => <Badge variant="muted">{counts.data?.[row.original.name] ?? 0}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active === false ? "muted" : "success"} dot>{row.original.is_active === false ? "Inactive" : "Active"}</Badge> },
  ], [counts.data]);

  const formCols = useMemo<ColumnDef<MembershipForm, unknown>[]>(() => [
    { accessorKey: "title", header: "Form", cell: ({ row }) => <span className="font-medium">{row.original.title}</span> },
    { accessorKey: "slug", header: "Slug", cell: ({ row }) => <span className="text-muted-foreground">/{row.original.slug}</span> },
    { id: "tiers", header: "Tiers", cell: ({ row }) => <Badge variant="muted">{row.original.type_ids?.length ?? 0}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"} dot>{row.original.is_active ? "Active" : "Draft"}</Badge> },
  ], []);

  return (
    <Layout>
      <PageHeader title="Memberships" description="Recurring membership subscriptions & signup forms" />

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_1fr_1fr_1.4fr]">
        <KpiTile label="Active members" value={String(activeTotal)} icon={IdCard} />
        <KpiTile label="Recurring / mo" value={stats.data ? money(stats.data.recurring_monthly_cents) : "…"} sub={stats.data ? `${stats.data.active_recurring} subscriptions` : ""} icon={Repeat} accent="text-emerald-600" />
        <KpiTile label="Tiers" value={String((types.data ?? []).length)} icon={Layers} accent="text-blue-600" />
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Members by tier</CardTitle></CardHeader>
          <CardContent className="p-2"><Donut height={130} data={donut} legend={false} centerLabel="Members" /></CardContent>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="types">Tiers</TabsTrigger>
          <TabsTrigger value="forms">Signup Forms</TabsTrigger>
        </TabsList>
        <TabsContent value="types">
          <DataTable columns={typeCols} tableKey="membership-types" data={types.data ?? []} loading={types.isLoading}
            onRowClick={(t) => setTierEdit(t)}
            searchPlaceholder="Search types…" emptyMessage="No membership types yet — create one to start."
            toolbar={<Button className="ml-auto" onClick={() => setTierEdit("new")}><Plus className="h-4 w-4" /> New tier</Button>} />
        </TabsContent>
        <TabsContent value="forms">
          <DataTable columns={formCols} tableKey="membership-forms" data={forms.data ?? []} loading={forms.isLoading}
            onRowClick={(f) => navigate(`/membership-forms/${f.id}`)}
            searchPlaceholder="Search forms…" emptyMessage="No signup forms yet — create one to start building."
            toolbar={
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New form</Button></DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>New membership signup form</DialogTitle></DialogHeader>
                  <div className="space-y-3">
                    <div className="space-y-1.5"><Label>Title</Label><Input value={ftitle} onChange={(e) => setFtitle(e.target.value)} placeholder="Join Chonk" /></div>
                    <div className="space-y-1.5"><Label>Slug</Label><Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="join" /></div>
                  </div>
                  <DialogFooter><Button disabled={!slug || !ftitle || createForm.isPending} onClick={() => createForm.mutate()}>Create & build</Button></DialogFooter>
                </DialogContent>
              </Dialog>
            } />
        </TabsContent>
      </Tabs>

      {tierEdit && <TierDialog tier={tierEdit === "new" ? null : tierEdit} onClose={() => setTierEdit(null)} />}
    </Layout>
  );
}

function TierDialog({ tier, onClose }: { tier: MembershipType | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(tier?.name ?? "");
  const [label, setLabel] = useState(tier?.tier ?? "");
  const [description, setDescription] = useState(tier?.description ?? "");
  const [price, setPrice] = useState(((tier?.price_cents ?? 0) / 100).toString());
  const [durationUnit, setDurationUnit] = useState(tier?.duration_unit ?? "year");
  const [interval, setInterval] = useState((tier?.duration_interval ?? 1).toString());
  const [graceDays, setGraceDays] = useState((tier?.grace_days ?? 30).toString());
  const [autoRenew, setAutoRenew] = useState(tier?.auto_renew_default ?? false);
  const [isActive, setIsActive] = useState(tier?.is_active ?? true);

  const save = useMutation({
    mutationFn: () => {
      const body: MembershipTypeInput = {
        name, tier: label || undefined, description: description || undefined,
        price_cents: Math.round(parseFloat(price || "0") * 100),
        duration_unit: durationUnit, duration_interval: parseInt(interval || "1", 10),
        grace_days: parseInt(graceDays || "0", 10), auto_renew_default: autoRenew, is_active: isActive,
      };
      return tier ? api.memberships.updateType(tier.id, body) : api.memberships.createType(body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mtypes"] });
      qc.invalidateQueries({ queryKey: ["membership-types"] });
      onClose();
      toast.success(tier ? "Tier updated" : "Tier created");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{tier ? "Edit tier" : "New membership tier"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Builder" /></div>
            <div className="space-y-1.5"><Label>Tier key</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="builder" /></div>
          </div>
          <div className="space-y-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What members get" /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5"><Label>Price ($)</Label><Input type="number" min="0" step="1" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Per</Label>
              <Select value={durationUnit} onValueChange={setDurationUnit}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="month">month</SelectItem><SelectItem value="year">year</SelectItem><SelectItem value="lifetime">lifetime</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Interval</Label><Input type="number" min="1" value={interval} onChange={(e) => setInterval(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Grace days</Label><Input type="number" min="0" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} /></div>
            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} /> Auto-renew by default</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!name || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : tier ? "Save changes" : "Create tier"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
