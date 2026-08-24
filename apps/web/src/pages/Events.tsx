import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { api, type EventItem } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "muted" | "warning"> = {
  active: "success", draft: "warning", completed: "muted", cancelled: "muted",
};

export function Events() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const events = useQuery({ queryKey: ["events"], queryFn: api.events.list });
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [capacity, setCapacity] = useState("");
  const create = useMutation({
    mutationFn: () => api.events.create({ slug, title, capacity: parseInt(capacity || "0", 10) }),
    onSuccess: (e) => { setSlug(""); setTitle(""); setCapacity(""); setOpen(false); qc.invalidateQueries({ queryKey: ["events"] }); navigate(`/events/${e.id}`); },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });

  const cols = useMemo<ColumnDef<EventItem, unknown>[]>(() => [
    { accessorKey: "title", header: "Event", cell: ({ row }) => <span className="font-medium">{row.original.title}</span> },
    { accessorKey: "event_type", header: "Type", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.event_type ?? "—"}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "muted"}>{row.original.status}</Badge> },
    { id: "reg", header: "Registered", cell: ({ row }) => <span className="text-muted-foreground">{row.original.registered}{row.original.capacity > 0 ? ` / ${row.original.capacity}` : ""}</span> },
  ], []);

  return (
    <Layout>
      <PageHeader title="Events" description="Trail days, camps, classes & registrations" />
      <DataTable columns={cols} data={events.data ?? []} loading={events.isLoading}
        onRowClick={(e) => navigate(`/events/${e.id}`)} searchPlaceholder="Search events…" emptyMessage="No events yet."
        toolbar={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New event</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New event</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Trail Work Day" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Slug</Label><Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="trail-day" /></div>
                  <div className="space-y-1.5"><Label>Capacity</Label><Input type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="0" /></div>
                </div>
              </div>
              <DialogFooter><Button disabled={!slug || !title || create.isPending} onClick={() => create.mutate()}>Create & edit</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />
    </Layout>
  );
}
