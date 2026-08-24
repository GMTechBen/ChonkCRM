import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Tag } from "lucide-react";
import { api, type Contact } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
      <PageHeader title="Contacts" description={data ? `${data.total} contacts` : "People & organizations"} />
      <DataTable
        columns={columns}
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
