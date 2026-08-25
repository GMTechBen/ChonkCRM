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
import { toast } from "@/components/ui/sonner";

export function Memberships() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "types";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const forms = useQuery({ queryKey: ["membership-forms"], queryFn: api.membershipForms.list });
  const counts = useQuery({ queryKey: ["membership-counts"], queryFn: api.memberships.counts });
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: api.reports.dashboard });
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

  const typeCols = useMemo<ColumnDef<MembershipType, unknown>[]>(() => [
    { accessorKey: "name", header: "Type", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "tier", header: "Tier", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.tier ?? "—"}</span> },
    { accessorKey: "price_cents", header: "Price", cell: ({ row }) => `${money(row.original.price_cents)}/${row.original.duration_unit}` },
    { id: "members", header: "Members", cell: ({ row }) => <Badge variant="muted">{counts.data?.[row.original.name] ?? 0}</Badge> },
  ], [counts.data]);

  const formCols = useMemo<ColumnDef<MembershipForm, unknown>[]>(() => [
    { accessorKey: "title", header: "Form", cell: ({ row }) => <span className="font-medium">{row.original.title}</span> },
    { accessorKey: "slug", header: "Slug", cell: ({ row }) => <span className="text-muted-foreground">/{row.original.slug}</span> },
    { id: "tiers", header: "Tiers", cell: ({ row }) => <Badge variant="muted">{row.original.type_ids?.length ?? 0}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "draft"}</Badge> },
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
          <CardContent className="p-2"><Donut height={130} data={donut} /></CardContent>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="types">Tiers</TabsTrigger>
          <TabsTrigger value="forms">Signup Forms</TabsTrigger>
        </TabsList>
        <TabsContent value="types">
          <DataTable columns={typeCols} tableKey="membership-types" data={types.data ?? []} loading={types.isLoading}
            searchPlaceholder="Search types…" emptyMessage="No membership types yet." />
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
    </Layout>
  );
}
