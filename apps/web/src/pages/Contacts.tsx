import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { api, type Contact } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Badge } from "@/components/ui/badge";

export function Contacts() {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ["contacts", "all"],
    queryFn: () => api.contacts.search("", 500),
  });

  const columns = useMemo<ColumnDef<Contact, unknown>[]>(() => [
    {
      accessorKey: "display_name",
      header: "Name",
      cell: ({ row }) => <span className="font-medium">{row.original.display_name}</span>,
    },
    {
      accessorKey: "kind",
      header: "Type",
      cell: ({ row }) => <Badge variant="muted" className="capitalize">{row.original.kind}</Badge>,
    },
    {
      id: "email",
      header: "Email",
      accessorFn: (c) => c.emails?.[0]?.address ?? "",
      cell: ({ getValue }) => <span className="text-muted-foreground">{(getValue() as string) || "—"}</span>,
    },
    {
      accessorKey: "lifecycle_stage",
      header: "Stage",
      cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.lifecycle_stage ?? "—"}</span>,
    },
  ], []);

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
      />
    </Layout>
  );
}
