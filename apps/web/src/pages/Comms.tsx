import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { api, type MsgTemplate } from "@/lib/api";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { prettify } from "@/lib/status";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

export function Comms() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "templates";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });
  const journeys = useQuery({ queryKey: ["journeys"], queryFn: api.comms.journeys });

  const [open, setOpen] = useState(false);
  const [tn, setTn] = useState("");
  const createTpl = useMutation({
    mutationFn: () => api.comms.createTemplate({ name: tn, channel: "email", subject: "", body: "Hi {{first_name}},\n\n" }),
    onSuccess: (t) => { setTn(""); setOpen(false); qc.invalidateQueries({ queryKey: ["templates"] }); toast.success("Template created"); navigate(`/templates/${t.id}`); },
  });

  const [jn, setJn] = useState("");
  const [jt, setJt] = useState("");
  const createJourney = useMutation({
    mutationFn: () => api.comms.createJourney({ name: jn, trigger_event: jt || undefined }),
    onSuccess: () => { setJn(""); setJt(""); qc.invalidateQueries({ queryKey: ["journeys"] }); toast.success("Journey created"); },
  });

  const tplCols = useMemo<ColumnDef<MsgTemplate, unknown>[]>(() => [
    { accessorKey: "name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "channel", header: "Channel", cell: ({ row }) => <Badge variant="muted" className="capitalize">{row.original.channel}</Badge> },
    { accessorKey: "subject", header: "Subject", cell: ({ row }) => <span className="text-muted-foreground">{row.original.subject ?? "—"}</span> },
  ], []);

  const [tplFilters, setTplFilters] = useState<ActiveFilter[]>([]);
  const tplFilterFields = useMemo<FilterField<MsgTemplate>[]>(() => {
    const channels = new Set<string>();
    for (const t of templates.data ?? []) if (t.channel) channels.add(t.channel);
    return [{ key: "channel", label: "Channel", options: [...channels].map((c) => ({ value: c, label: prettify(c) })), getValue: (t) => t.channel }];
  }, [templates.data]);
  const filteredTemplates = useMemo(() => applyFilters(templates.data ?? [], tplFilters, tplFilterFields), [templates.data, tplFilters, tplFilterFields]);

  return (
    <Layout>
      <PageHeader title="Communications" description="Templates & automated journeys" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="journeys">Journeys</TabsTrigger>
        </TabsList>

        <TabsContent value="templates">
          <FilterBar fields={tplFilterFields} filters={tplFilters} onChange={setTplFilters} />
          <DataTable
            columns={tplCols}
            data={filteredTemplates}
            loading={templates.isLoading}
            onRowClick={(t) => navigate(`/templates/${t.id}`)}
            searchPlaceholder="Search templates…"
            emptyMessage="No templates yet."
            toolbar={
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button className="ml-auto"><Plus className="h-4 w-4" /> New template</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>New email template</DialogTitle></DialogHeader>
                  <div className="space-y-1.5">
                    <Label>Name</Label>
                    <Input value={tn} onChange={(e) => setTn(e.target.value)} placeholder="Welcome email" autoFocus />
                  </div>
                  <DialogFooter>
                    <Button disabled={!tn || createTpl.isPending} onClick={() => createTpl.mutate()}>
                      Create & edit
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            }
          />
        </TabsContent>

        <TabsContent value="journeys">
          <Card>
            <CardContent className="pt-6">
              <div className="mb-4 flex flex-wrap items-end gap-2">
                <div className="flex-1"><Label className="mb-1 block">Name</Label>
                  <Input value={jn} onChange={(e) => setJn(e.target.value)} placeholder="Welcome Series" /></div>
                <div><Label className="mb-1 block">Trigger event (optional)</Label>
                  <Input value={jt} onChange={(e) => setJt(e.target.value)} placeholder="donation.completed" /></div>
                <Button disabled={!jn || createJourney.isPending} onClick={() => createJourney.mutate()}>Create</Button>
              </div>
              <ul className="divide-y">
                {journeys.data?.map((j) => (
                  <li key={j.id}>
                    <button onClick={() => navigate(`/journeys/${j.id}`)} className="w-full py-3 text-left hover:bg-muted/40">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{j.name}</span>
                        <Badge variant="muted">{j.trigger_event ? `on ${j.trigger_event}` : "manual"}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{(j.steps ?? []).map((s) => s.kind).join(" → ") || "no steps yet — open to build"}</p>
                    </button>
                  </li>
                ))}
                {journeys.data?.length === 0 && <li className="py-3 text-sm text-muted-foreground">No journeys yet.</li>}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </Layout>
  );
}
