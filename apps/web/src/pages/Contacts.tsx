import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Tag, Users, Heart, IdCard, HandHeart, Plus } from "lucide-react";
import { api, type Contact } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { Donut } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/sonner";

export function Contacts() {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ["contacts", "all"],
    queryFn: () => api.contacts.search("", 500),
  });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [open, setOpen] = useState(params.get("new") === "1");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const createContact = useMutation({
    mutationFn: () => api.contacts.create({ kind: "person", first_name: first, last_name: last, display_name: `${first} ${last}`.trim() }),
    onSuccess: (c) => { setFirst(""); setLast(""); setOpen(false); qc.invalidateQueries({ queryKey: ["contacts"] }); navigate(`/contacts/${c.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const breakdown = useMemo(() => {
    const rows = data?.contacts ?? [];
    const by: Record<string, number> = {};
    for (const c of rows) { const s = c.lifecycle_stage || "unspecified"; by[s] = (by[s] ?? 0) + 1; }
    const count = (s: string) => by[s] ?? 0;
    return {
      total: rows.length,
      donors: count("donor"), members: count("member"), volunteers: count("volunteer"),
      donut: Object.entries(by).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    };
  }, [data]);

  const columns = useMemo<ColumnDef<Contact, unknown>[]>(() => [
    { accessorKey: "display_name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.display_name}</span> },
    { accessorKey: "kind", header: "Type", cell: ({ row }) => <Badge variant="muted" className="capitalize">{row.original.kind}</Badge> },
    { id: "email", header: "Email", accessorFn: (c) => c.emails?.[0]?.address ?? "", cell: ({ getValue }) => <span className="text-muted-foreground">{(getValue() as string) || "—"}</span> },
    { accessorKey: "lifecycle_stage", header: "Stage", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.lifecycle_stage ?? "—"}</span> },
  ], []);

  const exportCsv = (rows: Contact[]) => {
    const header = "name,type,email,stage\n";
    const body = rows.map((c) => `"${c.display_name}",${c.kind},${c.emails?.[0]?.address ?? ""},${c.lifecycle_stage ?? ""}`).join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "contacts.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const bulkTag = async (rows: Contact[], tagId: string, clear: () => void) => {
    try {
      await Promise.all(rows.map((c) => api.contacts.addTag(c.id, tagId)));
      toast.success(`Tagged ${rows.length} contact${rows.length === 1 ? "" : "s"}`);
      clear();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to tag");
    }
  };

  return (
    <Layout>
      <PageHeader title="Contacts" description="People & organizations"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New contact</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New contact</DialogTitle></DialogHeader>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} autoFocus /></div>
                <div className="space-y-1.5"><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
              </div>
              <DialogFooter><Button disabled={(!first && !last) || createContact.isPending} onClick={() => createContact.mutate()}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_1fr_1fr_1fr_1.4fr]">
        <KpiTile label="Total" value={String(data?.total ?? breakdown.total)} icon={Users} />
        <KpiTile label="Donors" value={String(breakdown.donors)} icon={Heart} accent="text-emerald-600" />
        <KpiTile label="Members" value={String(breakdown.members)} icon={IdCard} accent="text-blue-600" />
        <KpiTile label="Volunteers" value={String(breakdown.volunteers)} icon={HandHeart} accent="text-amber-600" />
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">By lifecycle</CardTitle></CardHeader>
          <CardContent className="p-2"><Donut height={130} data={breakdown.donut} /></CardContent>
        </Card>
      </div>

      <DataTable
        columns={columns}
        tableKey="contacts"
        data={data?.contacts ?? []}
        loading={isLoading}
        onRowClick={(c) => navigate(`/contacts/${c.id}`)}
        searchPlaceholder="Search contacts…"
        emptyMessage="No contacts found."
        enableSelection
        bulkActions={(rows, clear) => (
          <>
            <Button size="sm" variant="outline" onClick={() => exportCsv(rows)}><Download className="h-4 w-4" /> Export CSV</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline"><Tag className="h-4 w-4" /> Add tag</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Apply tag</DropdownMenuLabel>
                {(tags.data ?? []).map((t) => (
                  <DropdownMenuItem key={t.id} onClick={() => bulkTag(rows, t.id, clear)}>{t.label}</DropdownMenuItem>
                ))}
                {(tags.data?.length ?? 0) === 0 && <DropdownMenuItem disabled>No tags</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      />
    </Layout>
  );
}
