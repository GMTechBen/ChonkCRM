import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, FolderOpen, CheckCircle2 } from "lucide-react";
import { api, type CaseRecord } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { InlineSelect } from "@/components/InlineSelect";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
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

const statusVariant: Record<string, "warning" | "success" | "muted"> = { open: "warning", resolved: "success", closed: "muted" };
const priorityVariant: Record<string, "destructive" | "warning" | "muted"> = { high: "destructive", normal: "warning", low: "muted" };
const statusOptions = [{ value: "open", label: "Open" }, { value: "resolved", label: "Resolved" }, { value: "closed", label: "Closed" }];
const priorityOptions = [{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }];

export function Cases() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const casesQ = useQuery({ queryKey: ["cases"], queryFn: () => api.cases.list() });
  const stats = useQuery({ queryKey: ["case-stats"], queryFn: api.cases.stats });
  const types = useQuery({ queryKey: ["case-types"], queryFn: api.cases.types });

  const [sp] = useSearchParams();
  const [open, setOpen] = useState(sp.get("new") === "1");
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);
  const [subject, setSubject] = useState("");
  const [typeId, setTypeId] = useState("");
  const [priority, setPriority] = useState("normal");
  const updateCase = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { status?: string; priority?: string } }) => api.cases.update(id, patch),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["cases"] }); toast.success("Case updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const create = useMutation({
    mutationFn: () => api.cases.create({ contact_id: contact!.id, subject, case_type_id: typeId || undefined, priority }),
    onSuccess: (k) => { setOpen(false); setContact(null); setSubject(""); qc.invalidateQueries({ queryKey: ["cases"] }); navigate(`/cases/${k.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const cols = useMemo<ColumnDef<CaseRecord, unknown>[]>(() => [
    { accessorKey: "subject", header: "Subject", cell: ({ row }) => <span className="font-medium">{row.original.subject}</span> },
    {
      accessorKey: "contact_name", header: "Contact",
      cell: ({ row }) => row.original.contact_name ? (
        <div className="flex items-center gap-2.5">
          <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px] font-medium">{initials(row.original.contact_name)}</AvatarFallback></Avatar>
          <span>{row.original.contact_name}</span>
        </div>
      ) : <span className="text-muted-foreground">—</span>,
    },
    { accessorKey: "case_type", header: "Type", cell: ({ row }) => <span className="text-muted-foreground">{row.original.case_type ?? "—"}</span> },
    {
      accessorKey: "priority", header: "Priority",
      cell: ({ row }) => (
        <InlineSelect value={row.original.priority} options={priorityOptions}
          onSave={(v) => updateCase.mutateAsync({ id: row.original.id, patch: { priority: v } })}
          renderValue={(v) => <Badge variant={priorityVariant[v ?? ""] ?? "muted"} dot>{prettify(v)}</Badge>} />
      ),
    },
    {
      accessorKey: "status", header: "Status",
      cell: ({ row }) => (
        <InlineSelect value={row.original.status} options={statusOptions}
          onSave={(v) => updateCase.mutateAsync({ id: row.original.id, patch: { status: v } })}
          renderValue={(v) => <Badge variant={statusVariant[v ?? ""] ?? "muted"} dot>{prettify(v)}</Badge>} />
      ),
    },
    { accessorKey: "opened_date", header: "Opened", cell: ({ row }) => <span className="text-muted-foreground">{new Date(row.original.opened_date).toLocaleDateString()}</span> },
  ], [updateCase]);

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const filterFields = useMemo<FilterField<CaseRecord>[]>(() => {
    const typesSet = new Set<string>();
    for (const k of casesQ.data ?? []) if (k.case_type) typesSet.add(k.case_type);
    return [
      { key: "status", label: "Status", options: statusOptions, getValue: (k) => k.status },
      { key: "priority", label: "Priority", options: priorityOptions, getValue: (k) => k.priority },
      { key: "type", label: "Type", options: [...typesSet].map((t) => ({ value: t, label: t })), getValue: (k) => k.case_type },
    ];
  }, [casesQ.data]);
  const filteredCases = useMemo(() => applyFilters(casesQ.data ?? [], filters, filterFields), [casesQ.data, filters, filterFields]);

  return (
    <Layout>
      <PageHeader title="Cases" description="Case management & tracked matters"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New case</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New case</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Contact</Label><ContactPicker value={contact} onChange={setContact} /></div>
                <div className="space-y-1.5"><Label>Subject</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Scholarship application review" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Type</Label>
                    <Select value={typeId} onValueChange={setTypeId}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>{(types.data ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select></div>
                  <div className="space-y-1.5"><Label>Priority</Label>
                    <Select value={priority} onValueChange={setPriority}><SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{["low", "normal", "high"].map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent></Select></div>
                </div>
              </div>
              <DialogFooter><Button disabled={!contact || !subject || create.isPending} onClick={() => create.mutate()}>Create case</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <KpiTile label="Open cases" value={stats.data ? String(stats.data.open) : "…"} icon={FolderOpen} accent="text-amber-600" />
        <KpiTile label="Resolved / closed" value={stats.data ? String(stats.data.resolved) : "…"} icon={CheckCircle2} accent="text-emerald-600" />
      </div>

      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />

      <DataTable columns={cols} tableKey="cases" data={filteredCases} loading={casesQ.isLoading}
        onRowClick={(k) => navigate(`/cases/${k.id}`)} searchPlaceholder="Search cases…" emptyMessage="No cases yet." />
    </Layout>
  );
}
