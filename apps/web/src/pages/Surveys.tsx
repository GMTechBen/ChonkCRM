import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, ClipboardList, FileSignature, MessageSquare } from "lucide-react";
import { api, type Survey } from "@/lib/api";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { prettify } from "@/lib/status";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted"> = { published: "success", draft: "warning", closed: "muted" };

export function Surveys() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const surveys = useQuery({ queryKey: ["surveys"], queryFn: api.surveys.list });

  const [sp] = useSearchParams();
  const [open, setOpen] = useState(sp.get("new") === "1");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("survey");
  const [description, setDescription] = useState("");
  const create = useMutation({
    mutationFn: () => api.surveys.create({ title, kind, description }),
    onSuccess: (s) => { setOpen(false); setTitle(""); setDescription(""); setKind("survey"); qc.invalidateQueries({ queryKey: ["surveys"] }); navigate(`/surveys/${s.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const list = surveys.data ?? [];
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const filterFields = useMemo<FilterField<Survey>[]>(() => {
    const statuses = new Set<string>(), kinds = new Set<string>();
    for (const s of list) { if (s.status) statuses.add(s.status); if (s.kind) kinds.add(s.kind); }
    return [
      { key: "status", label: "Status", options: [...statuses].map((s) => ({ value: s, label: prettify(s) })), getValue: (r) => r.status },
      { key: "kind", label: "Type", options: [...kinds].map((k) => ({ value: k, label: prettify(k) })), getValue: (r) => r.kind },
    ];
  }, [list]);
  const filteredSurveys = useMemo(() => applyFilters(list, filters, filterFields), [list, filters, filterFields]);
  const published = list.filter((s) => s.status === "published").length;
  const totalResponses = list.reduce((n, s) => n + s.response_count, 0);

  const cols = useMemo<ColumnDef<Survey, unknown>[]>(() => [
    { accessorKey: "title", header: "Title", cell: ({ row }) => (
      <div className="flex items-center gap-2">
        {row.original.kind === "petition" ? <FileSignature className="h-4 w-4 text-muted-foreground" /> : <ClipboardList className="h-4 w-4 text-muted-foreground" />}
        <span className="font-medium">{row.original.title}</span>
      </div>
    ) },
    { accessorKey: "kind", header: "Type", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.kind}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "muted"} dot className="capitalize">{row.original.status}</Badge> },
    { accessorKey: "response_count", header: "Responses", cell: ({ row }) => <span className="font-medium">{row.original.response_count}</span> },
    { id: "link", header: "Public URL", cell: ({ row }) => row.original.status === "published"
      ? <a href={`/s/${row.original.slug}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">/s/{row.original.slug}</a>
      : <span className="text-muted-foreground">—</span> },
  ], []);

  return (
    <Layout>
      <PageHeader title="Surveys & Petitions" description="Publish web-accessible forms that feed responses into the CRM"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New survey or petition</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div><Label>Type</Label>
                  <Select value={kind} onValueChange={setKind}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="survey">Survey (questions)</SelectItem>
                      <SelectItem value="petition">Petition (collect signatures)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="2026 Rider Survey" /></div>
                <div><Label>Description</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Shown at the top of the public page" /></div>
              </div>
              <DialogFooter><Button onClick={() => create.mutate()} disabled={!title || create.isPending}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />
      <div className="mb-6 grid grid-cols-3 gap-4">
        <KpiTile label="Surveys & petitions" value={String(list.length)} icon={ClipboardList} />
        <KpiTile label="Published" value={String(published)} icon={FileSignature} accent="text-emerald-600" />
        <KpiTile label="Total responses" value={String(totalResponses)} icon={MessageSquare} accent="text-blue-600" />
      </div>
      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />
      <DataTable columns={cols} tableKey="surveys" data={filteredSurveys} onRowClick={(r) => navigate(`/surveys/${r.id}`)} loading={surveys.isLoading} />
    </Layout>
  );
}
