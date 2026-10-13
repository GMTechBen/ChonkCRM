import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Award, Layers, FolderOpen, CalendarClock } from "lucide-react";
import { api, money, type Grant } from "@/lib/api";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { InlineSelect } from "@/components/InlineSelect";
import { prettify } from "@/lib/status";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { BarMini } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted" | "destructive" | "default"> = {
  awarded: "success", reporting: "default", closed: "muted", applied: "warning", prospect: "warning", declined: "destructive",
};
const GRANT_STAGES = ["prospect", "applied", "awarded", "reporting", "closed", "declined"];
const grantStageOptions = GRANT_STAGES.map((s) => ({ value: s, label: prettify(s) }));

export function Grants() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const grants = useQuery({ queryKey: ["grants"], queryFn: api.grants.list });
  const stats = useQuery({ queryKey: ["grant-stats"], queryFn: api.grants.stats });
  const updateGrant = useMutation({
    // The grant update is a full-body replace (name is required), so send the
    // whole record with just the status changed to avoid clobbering fields.
    mutationFn: ({ g, status }: { g: Grant; status: string }) => api.grants.update(g.id, {
      name: g.name, grantor: g.grantor, program: g.program, status,
      amount_requested_cents: g.amount_requested_cents, amount_awarded_cents: g.amount_awarded_cents,
      fund_id: g.fund_id, submitted_date: g.submitted_date, decision_date: g.decision_date,
      report_due_date: g.report_due_date, notes: g.notes,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["grants"] }); qc.invalidateQueries({ queryKey: ["grant-stats"] }); toast.success("Stage updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const [sp] = useSearchParams();
  const [open, setOpen] = useState(sp.get("new") === "1");
  const [name, setName] = useState("");
  const [grantor, setGrantor] = useState("");
  const [requested, setRequested] = useState("");
  const create = useMutation({
    mutationFn: () => api.grants.create({ name, grantor, amount_requested_cents: Math.round(parseFloat(requested || "0") * 100), status: "prospect" }),
    onSuccess: (g) => { setName(""); setGrantor(""); setRequested(""); setOpen(false); qc.invalidateQueries({ queryKey: ["grants"] }); navigate(`/grants/${g.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const cols = useMemo<ColumnDef<Grant, unknown>[]>(() => [
    { accessorKey: "name", header: "Grant", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "grantor", header: "Grantor", cell: ({ row }) => <span className="text-muted-foreground">{row.original.grantor || "—"}</span> },
    {
      accessorKey: "status", header: "Stage",
      cell: ({ row }) => (
        <InlineSelect value={row.original.status} options={grantStageOptions}
          onSave={(v) => updateGrant.mutateAsync({ g: row.original, status: v })}
          renderValue={(v) => <Badge variant={statusVariant[v ?? ""] ?? "muted"} dot className="capitalize">{v}</Badge>} />
      ),
    },
    { id: "amount", header: "Amount", cell: ({ row }) => { const g = row.original; const c = g.amount_awarded_cents || g.amount_requested_cents; return <span className="font-medium">{money(c)}</span>; } },
    { accessorKey: "report_due_date", header: "Report due", cell: ({ row }) => <span className="text-muted-foreground">{row.original.report_due_date ? new Date(row.original.report_due_date).toLocaleDateString() : "—"}</span> },
  ], [updateGrant]);

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const filterFields = useMemo<FilterField<Grant>[]>(() => {
    const statuses = new Set<string>();
    for (const g of grants.data ?? []) if (g.status) statuses.add(g.status);
    return [{ key: "status", label: "Stage", options: [...statuses].map((s) => ({ value: s, label: prettify(s) })), getValue: (g) => g.status }];
  }, [grants.data]);
  const filteredGrants = useMemo(() => applyFilters(grants.data ?? [], filters, filterFields), [grants.data, filters, filterFields]);

  const pipelineData = (stats.data?.by_status ?? []).map((s) => ({ name: s.status, dollars: s.cents / 100 }));

  return (
    <Layout>
      <PageHeader title="Grants" description="Foundation & government grant pipeline"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New grant</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New grant</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Grant name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="2026 Catnip Garden Grant" /></div>
                <div className="space-y-1.5"><Label>Grantor</Label><Input value={grantor} onChange={(e) => setGrantor(e.target.value)} placeholder="REI Cooperative Action Fund" /></div>
                <div className="space-y-1.5"><Label>Amount requested ($)</Label><Input type="number" value={requested} onChange={(e) => setRequested(e.target.value)} placeholder="50000" /></div>
              </div>
              <DialogFooter><Button disabled={!name || create.isPending} onClick={() => create.mutate()}>Create & edit</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        <KpiTile label="Awarded (all time)" value={stats.data ? money(stats.data.total_awarded_cents) : "…"} icon={Award} accent="text-emerald-600" />
        <KpiTile label="In pipeline" value={stats.data ? money(stats.data.pipeline_cents) : "…"} sub="requested, pending" icon={Layers} accent="text-blue-600" />
        <KpiTile label="Open grants" value={stats.data ? String(stats.data.open_count) : "…"} icon={FolderOpen} accent="text-violet-600" />
        <KpiTile label="Deadlines" value={stats.data ? String(stats.data.upcoming_deadlines.length) : "…"} sub="upcoming reports" icon={CalendarClock} accent="text-amber-600" />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Pipeline by stage</CardTitle><CardDescription>Grant value at each stage</CardDescription></CardHeader>
          <CardContent><BarMini height={200} xKey="name" yKey="dollars" fmt={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} data={pipelineData} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Upcoming report deadlines</CardTitle></CardHeader>
          <CardContent>
            {(stats.data?.upcoming_deadlines?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">None upcoming.</p>
            ) : (
              <ul className="space-y-2">
                {stats.data!.upcoming_deadlines.map((d) => (
                  <li key={d.id} className="flex items-center justify-between text-sm">
                    <button onClick={() => navigate(`/grants/${d.id}`)} className="text-left hover:underline">
                      <span className="font-medium">{d.name}</span>
                      <span className="block text-xs text-muted-foreground">{d.grantor}</span>
                    </button>
                    <Badge variant="warning">{new Date(d.due_date).toLocaleDateString()}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />

      <DataTable columns={cols} tableKey="grants" data={filteredGrants} loading={grants.isLoading}
        onRowClick={(g) => navigate(`/grants/${g.id}`)} searchPlaceholder="Search grants…" emptyMessage="No grants yet." />
    </Layout>
  );
}
