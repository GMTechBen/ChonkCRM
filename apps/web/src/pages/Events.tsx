import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Calendar, Users, Gauge } from "lucide-react";
import { api, type EventItem } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { KpiTile } from "@/components/KpiTile";
import { BarMini, Donut } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { prettify } from "@/lib/status";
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
  const [sp] = useSearchParams();
  const [open, setOpen] = useState(sp.get("new") === "1");
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [capacity, setCapacity] = useState("");
  const create = useMutation({
    mutationFn: () => api.events.create({ slug, title, capacity: parseInt(capacity || "0", 10) }),
    onSuccess: (e) => { setSlug(""); setTitle(""); setCapacity(""); setOpen(false); qc.invalidateQueries({ queryKey: ["events"] }); navigate(`/events/${e.id}`); },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });

  const viz = useMemo(() => {
    const rows = events.data ?? [];
    const now = Date.now();
    const upcoming = rows.filter((e) => (e.start_at ? new Date(e.start_at).getTime() >= now : e.status === "active")).length;
    const totalReg = rows.reduce((s, e) => s + e.registered, 0);
    const withCap = rows.filter((e) => e.capacity > 0);
    const avgFill = withCap.length ? Math.round(withCap.reduce((s, e) => s + Math.min(1, e.registered / e.capacity), 0) / withCap.length * 100) : 0;
    const byType: Record<string, number> = {};
    for (const e of rows) { const t = e.event_type || "other"; byType[t] = (byType[t] ?? 0) + 1; }
    return {
      upcoming, totalReg, avgFill,
      regByEvent: rows.filter((e) => e.registered > 0).slice(0, 8).map((e) => ({ name: e.title, registered: e.registered })),
      typeDonut: Object.entries(byType).map(([name, value]) => ({ name, value })),
    };
  }, [events.data]);

  const cols = useMemo<ColumnDef<EventItem, unknown>[]>(() => [
    { accessorKey: "title", header: "Event", cell: ({ row }) => <span className="font-medium">{row.original.title}</span> },
    { accessorKey: "event_type", header: "Type", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.event_type ?? "—"}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "muted"} dot className="capitalize">{row.original.status}</Badge> },
    { id: "reg", header: "Registered", cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.original.registered}{row.original.capacity > 0 ? ` / ${row.original.capacity}` : ""}</span> },
  ], []);

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const filterFields = useMemo<FilterField<EventItem>[]>(() => {
    const statuses = new Set<string>(), typesSet = new Set<string>();
    for (const e of events.data ?? []) { if (e.status) statuses.add(e.status); if (e.event_type) typesSet.add(e.event_type); }
    return [
      { key: "status", label: "Status", options: [...statuses].map((s) => ({ value: s, label: prettify(s) })), getValue: (e) => e.status },
      { key: "type", label: "Type", options: [...typesSet].map((t) => ({ value: t, label: prettify(t) })), getValue: (e) => e.event_type },
    ];
  }, [events.data]);
  const filteredEvents = useMemo(() => applyFilters(events.data ?? [], filters, filterFields), [events.data, filters, filterFields]);

  return (
    <Layout>
      <PageHeader title="Events" description="Adoption fairs, clinics, socials & registrations" />

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <KpiTile label="Upcoming events" value={String(viz.upcoming)} icon={Calendar} />
        <KpiTile label="Total registrations" value={String(viz.totalReg)} icon={Users} accent="text-blue-600" />
        <KpiTile label="Avg fill rate" value={`${viz.avgFill}%`} icon={Gauge} accent="text-emerald-600" />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Registrations by event</CardTitle></CardHeader>
          <CardContent><BarMini height={190} horizontal xKey="name" yKey="registered" data={viz.regByEvent} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">By type</CardTitle></CardHeader>
          <CardContent className="p-2"><Donut height={170} data={viz.typeDonut} /></CardContent>
        </Card>
      </div>

      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />

      <DataTable columns={cols} tableKey="events" data={filteredEvents} loading={events.isLoading}
        onRowClick={(e) => navigate(`/events/${e.id}`)} searchPlaceholder="Search events…" emptyMessage="No events yet."
        toolbar={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New event</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New event</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Adoption Fair" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Slug</Label><Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="adoption-fair" /></div>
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
