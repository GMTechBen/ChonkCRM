import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, HandCoins, CircleDollarSign, Clock, CalendarClock } from "lucide-react";
import { api, money, type Pledge } from "@/lib/api";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { ContactPicker } from "@/components/ContactPicker";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials, prettify } from "@/lib/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted"> = { active: "warning", completed: "success", cancelled: "muted", planned: "muted" };

export function Pledges() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pledges = useQuery({ queryKey: ["pledges"], queryFn: api.pledges.list });
  const stats = useQuery({ queryKey: ["pledge-stats"], queryFn: api.pledges.stats });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });

  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [installments, setInstallments] = useState("12");
  const [frequency, setFrequency] = useState("month");
  const [fundId, setFundId] = useState("");
  const create = useMutation({
    mutationFn: () => api.pledges.create({ contact_id: contact!.id, amount_cents: Math.round(parseFloat(amount || "0") * 100), installments: parseInt(installments || "1", 10), frequency, fund_id: fundId || undefined }),
    onSuccess: (p) => { setOpen(false); setContact(null); setAmount(""); qc.invalidateQueries({ queryKey: ["pledges"] }); navigate(`/pledges/${p.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const cols = useMemo<ColumnDef<Pledge, unknown>[]>(() => [
    {
      accessorKey: "contact_name", header: "Donor",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px] font-medium">{initials(row.original.contact_name)}</AvatarFallback></Avatar>
          <span className="font-medium">{row.original.contact_name}</span>
        </div>
      ),
    },
    { accessorKey: "amount_cents", header: "Pledged", cell: ({ row }) => <span className="tabular-nums">{money(row.original.amount_cents)}</span> },
    { id: "progress", header: "Progress", cell: ({ row }) => {
        const p = row.original; const pct = p.amount_cents > 0 ? Math.round((p.paid_cents / p.amount_cents) * 100) : 0;
        return <div className="flex items-center gap-2"><div className="h-2 w-24 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div><span className="text-xs text-muted-foreground">{pct}%</span></div>;
      } },
    { accessorKey: "installments", header: "Schedule", cell: ({ row }) => <span className="text-muted-foreground">{row.original.installments}× {row.original.frequency}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "muted"} dot>{prettify(row.original.status)}</Badge> },
  ], []);

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const filterFields = useMemo<FilterField<Pledge>[]>(() => {
    const statuses = new Set<string>();
    for (const p of pledges.data ?? []) if (p.status) statuses.add(p.status);
    return [{ key: "status", label: "Status", options: [...statuses].map((s) => ({ value: s, label: prettify(s) })), getValue: (p) => p.status }];
  }, [pledges.data]);
  const filteredPledges = useMemo(() => applyFilters(pledges.data ?? [], filters, filterFields), [pledges.data, filters, filterFields]);

  return (
    <Layout>
      <PageHeader title="Pledges" description="Multi-installment giving commitments"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New pledge</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New pledge</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Donor</Label><ContactPicker value={contact} onChange={setContact} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Total amount ($)</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1200" /></div>
                  <div className="space-y-1.5"><Label>Installments</Label><Input type="number" value={installments} onChange={(e) => setInstallments(e.target.value)} /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Frequency</Label>
                    <Select value={frequency} onValueChange={setFrequency}><SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{["week", "month", "quarter", "year"].map((f) => <SelectItem key={f} value={f} className="capitalize">{f}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-1.5"><Label>Fund</Label>
                    <Select value={fundId} onValueChange={setFundId}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>{(funds.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></div>
                </div>
              </div>
              <DialogFooter><Button disabled={!contact || !amount || create.isPending} onClick={() => create.mutate()}>Create pledge</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        <KpiTile label="Total pledged" value={stats.data ? money(stats.data.total_pledged_cents) : "…"} icon={HandCoins} />
        <KpiTile label="Collected" value={stats.data ? money(stats.data.paid_cents) : "…"} icon={CircleDollarSign} accent="text-emerald-600" />
        <KpiTile label="Outstanding" value={stats.data ? money(stats.data.outstanding_cents) : "…"} icon={Clock} accent="text-amber-600" />
        <KpiTile label="Due this month" value={stats.data ? money(stats.data.due_this_month_cents) : "…"} icon={CalendarClock} accent="text-blue-600" />
      </div>

      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />

      <DataTable columns={cols} tableKey="pledges" data={filteredPledges} loading={pledges.isLoading}
        onRowClick={(p) => navigate(`/pledges/${p.id}`)} searchPlaceholder="Search pledges…" emptyMessage="No pledges yet." />
    </Layout>
  );
}
