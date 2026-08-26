import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Zap, Trash2, Play, Power, History } from "lucide-react";
import { api, type Automation, type AutomationInput, type CatalogAction } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const OPS = [{ v: "eq", l: "is" }, { v: "gte", l: "≥" }, { v: "gt", l: ">" }, { v: "lte", l: "≤" }, { v: "lt", l: "<" }];
type CondRow = { id: number; field: string; op: string; value: string };
type ActRow = { id: number; type: string; value: string; value2?: string };
const LIFECYCLES = ["donor", "member", "volunteer", "prospect", "lapsed"];
let seq = 0;

export function Automations() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const list = useQuery({ queryKey: ["automations"], queryFn: api.automations.list });
  const catalog = useQuery({ queryKey: ["automation-catalog"], queryFn: api.automations.catalog });
  const [editing, setEditing] = useState<Automation | "new" | null>(null);
  const [runsFor, setRunsFor] = useState<Automation | null>(null);

  // Open the builder prefilled from the segment-builder shortcut (?segment=&name=).
  useEffect(() => {
    if (params.get("segment")) setEditing("new");
  }, [params]);

  const toggle = useMutation({
    mutationFn: (a: Automation) => api.automations.update(a.id, { is_active: !a.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations"] }),
  });
  const runNow = useMutation({
    mutationFn: (a: Automation) => api.automations.runNow(a.id),
    onSuccess: (r) => { toast.success(`Actioned ${r.actioned} contact${r.actioned === 1 ? "" : "s"}`); qc.invalidateQueries({ queryKey: ["automations"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Run failed"),
  });
  const del = useMutation({
    mutationFn: (a: Automation) => api.automations.remove(a.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations"] }),
  });

  const triggerLabel = (ev: string) => catalog.data?.triggers.find((t) => t.event === ev)?.label ?? ev;

  return (
    <Layout>
      <PageHeader title="Automations" description="Zapier-style rules over your data: a trigger → conditions → actions"
        actions={<Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> New automation</Button>} />

      <div className="space-y-3">
        {(list.data ?? []).map((a) => (
          <Card key={a.id}>
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{a.name}</span>
                  <Badge variant={a.is_active ? "success" : "muted"}>{a.is_active ? "Active" : "Paused"}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground/70">{triggerLabel(a.trigger)}</span>
                  {a.conditions.length > 0 && ` · ${a.conditions.length} condition${a.conditions.length === 1 ? "" : "s"}`}
                  {` · ${a.actions.length} action${a.actions.length === 1 ? "" : "s"}`}
                </p>
              </div>
              {a.trigger === "segment.entered" && (
                <Button variant="outline" size="sm" onClick={() => runNow.mutate(a)} disabled={runNow.isPending}><Play className="h-4 w-4" /> Run now</Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setRunsFor(a)}><History className="h-4 w-4" /> Log</Button>
              <Button variant="ghost" size="sm" onClick={() => toggle.mutate(a)}><Power className="h-4 w-4" /> {a.is_active ? "Pause" : "Enable"}</Button>
              <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>Edit</Button>
              <Button variant="ghost" size="icon" className="text-destructive" onClick={() => { if (confirm("Delete this automation?")) del.mutate(a); }}><Trash2 className="h-4 w-4" /></Button>
            </CardContent>
          </Card>
        ))}
        {list.data?.length === 0 && (
          <Card><CardContent className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
            <Zap className="h-8 w-8" /> <p>No automations yet. Create one to trigger actions when a donor gives, reaches a level, or joins.</p>
          </CardContent></Card>
        )}
      </div>

      {editing && catalog.data && (
        <Builder
          catalog={catalog.data}
          existing={editing === "new" ? null : editing}
          prefill={editing === "new" ? { segmentId: params.get("segment") ?? undefined, name: params.get("name") ?? undefined } : undefined}
          onClose={() => { setEditing(null); if (params.get("segment")) setParams({}); }}
          onSaved={() => { qc.invalidateQueries({ queryKey: ["automations"] }); setEditing(null); if (params.get("segment")) setParams({}); }}
        />
      )}
      {runsFor && <RunsDialog automation={runsFor} onClose={() => setRunsFor(null)} />}
    </Layout>
  );
}

function Builder({ catalog, existing, prefill, onClose, onSaved }: {
  catalog: { triggers: { event: string; label: string; fields: { key: string; label: string; type: string }[] }[]; actions: CatalogAction[] };
  existing: Automation | null;
  prefill?: { segmentId?: string; name?: string };
  onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? prefill?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [trigger, setTrigger] = useState(existing?.trigger ?? (prefill?.segmentId ? "segment.entered" : "donation.completed"));
  const [segmentId, setSegmentId] = useState(existing?.segment_id ?? prefill?.segmentId ?? "");
  const [backfill, setBackfill] = useState(existing?.backfill ?? false);
  const [conds, setConds] = useState<CondRow[]>(() =>
    (existing?.conditions ?? []).map((c) => ({ id: ++seq, field: String(c.field ?? ""), op: String(c.op ?? "gte"), value: String(c.value ?? "") })));
  const [acts, setActs] = useState<ActRow[]>(() =>
    (existing?.actions ?? []).map((a) => {
      const rec = a as Record<string, unknown>;
      const cat = catalog.actions.find((x) => x.type === a.type);
      if (cat?.source === "keyvalue") {
        return { id: ++seq, type: String(a.type ?? ""), value: String(rec.field_key ?? ""), value2: String(rec.field_value ?? "") };
      }
      const param = cat?.param ?? "value";
      return { id: ++seq, type: String(a.type ?? ""), value: String(rec[param] ?? "") };
    }));

  // Reference data for action param pickers.
  const journeys = useQuery({ queryKey: ["journeys"], queryFn: api.comms.journeys });
  const templates = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const types = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const lists = useQuery({ queryKey: ["lists"], queryFn: api.lists.all });
  const segments = useMemo(() => (lists.data ?? []).filter((l) => l.kind === "smart"), [lists.data]);

  const trig = catalog.triggers.find((t) => t.event === trigger);
  const isSegment = trigger === "segment.entered";

  const save = useMutation({
    mutationFn: () => {
      const conditions = conds.filter((c) => c.field).map((c) => {
        const f = trig?.fields.find((x) => x.key === c.field);
        return { field: c.field, op: c.op, value: f?.type === "number" ? Number(c.value) : c.value };
      });
      const actions = acts.filter((a) => a.type).map((a) => {
        const cat = catalog.actions.find((x) => x.type === a.type);
        if (cat?.source === "keyvalue") return { type: a.type, field_key: a.value, field_value: a.value2 ?? "" };
        const param = cat?.param ?? "value";
        return { type: a.type, [param]: a.value };
      });
      const body: AutomationInput = { name, description, trigger, actions, conditions, backfill };
      if (isSegment) body.segment_id = segmentId;
      return existing ? api.automations.update(existing.id, body) : api.automations.create(body);
    },
    onSuccess: onSaved,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const paramControl = (a: ActRow, patch: (p: Partial<ActRow>) => void) => {
    const cat = catalog.actions.find((x) => x.type === a.type);
    const source = cat?.source;
    const sel = (items: { id: string; name?: string; label?: string }[], ph: string) => (
      <Select value={a.value} onValueChange={(v) => patch({ value: v })}><SelectTrigger className="w-56"><SelectValue placeholder={ph} /></SelectTrigger>
        <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.name ?? i.label}</SelectItem>)}</SelectContent></Select>
    );
    switch (source) {
      case "journey": return sel(journeys.data ?? [], "Choose journey…");
      case "template": {
        const chan = a.type === "send_sms" ? "sms" : "email";
        const tpls = (templates.data ?? []).filter((t) => t.channel === chan);
        return sel(tpls, chan === "sms" ? "Choose SMS template…" : "Choose email template…");
      }
      case "membership_type": return sel(types.data ?? [], "Choose tier…");
      case "list": return sel(lists.data ?? [], "Choose list…");
      case "tag": return sel((tags.data ?? []).map((t) => ({ id: t.id, name: t.label })), "Choose tag…");
      case "text": return <Input className="w-56" value={a.value} onChange={(e) => patch({ value: e.target.value })} placeholder="Text…" />;
      case "lifecycle":
        return (
          <Select value={a.value} onValueChange={(v) => patch({ value: v })}><SelectTrigger className="w-56"><SelectValue placeholder="Choose stage…" /></SelectTrigger>
            <SelectContent>{LIFECYCLES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent></Select>
        );
      case "keyvalue":
        return (
          <div className="flex items-center gap-2">
            <Input className="w-40" value={a.value} onChange={(e) => patch({ value: e.target.value })} placeholder="field key" />
            <Input className="w-40" value={a.value2 ?? ""} onChange={(e) => patch({ value2: e.target.value })} placeholder="value" />
          </div>
        );
      default: return null;
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-full max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{existing ? "Edit automation" : "New automation"}</DialogTitle></DialogHeader>
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Major donor upgrade" /></div>
            <div><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" /></div>
          </div>

          {/* Trigger */}
          <div className="rounded-lg border p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">When (trigger)</p>
            <Select value={trigger} onValueChange={(v) => { setTrigger(v); setConds([]); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{catalog.triggers.map((t) => <SelectItem key={t.event} value={t.event}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            {isSegment && (
              <div className="mt-3 space-y-2">
                <Label className="text-xs">Segment</Label>
                <Select value={segmentId} onValueChange={setSegmentId}>
                  <SelectTrigger><SelectValue placeholder="Choose a smart segment…" /></SelectTrigger>
                  <SelectContent>{segments.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} ({s.count})</SelectItem>)}</SelectContent>
                </Select>
                {!existing && (
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox checked={backfill} onCheckedChange={(v) => setBackfill(!!v)} />
                    Also run actions for contacts already in this segment
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Conditions (only when the trigger exposes fields) */}
          {trig && trig.fields.length > 0 && (
            <div className="rounded-lg border p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Only if (conditions)</p>
              <div className="space-y-2">
                {conds.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center gap-2">
                    <Select value={c.field} onValueChange={(v) => setConds((rs) => rs.map((x) => x.id === c.id ? { ...x, field: v } : x))}>
                      <SelectTrigger className="w-48"><SelectValue placeholder="Field…" /></SelectTrigger>
                      <SelectContent>{trig.fields.map((f) => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <Select value={c.op} onValueChange={(v) => setConds((rs) => rs.map((x) => x.id === c.id ? { ...x, op: v } : x))}>
                      <SelectTrigger className="w-20"><SelectValue /></SelectTrigger>
                      <SelectContent>{OPS.map((o) => <SelectItem key={o.v} value={o.v}>{o.l}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input className="w-40" value={c.value} onChange={(e) => setConds((rs) => rs.map((x) => x.id === c.id ? { ...x, value: e.target.value } : x))} placeholder="value" />
                    <Button variant="ghost" size="icon" onClick={() => setConds((rs) => rs.filter((x) => x.id !== c.id))}><X className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setConds((rs) => [...rs, { id: ++seq, field: trig.fields[0]?.key ?? "", op: "gte", value: "" }])}><Plus className="h-4 w-4" /> Add condition</Button>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="rounded-lg border p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Then (actions)</p>
            <div className="space-y-2">
              {acts.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center gap-2">
                  <Select value={a.type} onValueChange={(v) => setActs((rs) => rs.map((x) => x.id === a.id ? { ...x, type: v, value: "" } : x))}>
                    <SelectTrigger className="w-48"><SelectValue placeholder="Action…" /></SelectTrigger>
                    <SelectContent>{catalog.actions.map((ca) => <SelectItem key={ca.type} value={ca.type}>{ca.label}</SelectItem>)}</SelectContent>
                  </Select>
                  {paramControl(a, (p) => setActs((rs) => rs.map((x) => x.id === a.id ? { ...x, ...p } : x)))}
                  <Button variant="ghost" size="icon" onClick={() => setActs((rs) => rs.filter((x) => x.id !== a.id))}><X className="h-4 w-4" /></Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => setActs((rs) => [...rs, { id: ++seq, type: "", value: "" }])}><Plus className="h-4 w-4" /> Add action</Button>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={!name || acts.filter((a) => a.type).length === 0 || (isSegment && !segmentId) || save.isPending}>
              {existing ? "Save changes" : "Create automation"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RunsDialog({ automation, onClose }: { automation: Automation; onClose: () => void }) {
  const runs = useQuery({ queryKey: ["automation-runs", automation.id], queryFn: () => api.automations.runs(automation.id) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[80vh] w-full max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>{automation.name} — run log</DialogTitle></DialogHeader>
        <div className="space-y-1.5">
          {(runs.data ?? []).map((r, i) => (
            <div key={i} className="flex items-center justify-between border-b py-1.5 text-sm last:border-0">
              <span><Badge variant={r.matched ? "success" : "muted"} className="mr-2">{r.matched ? "matched" : "no match"}</Badge>{r.event}</span>
              <span className="text-xs text-muted-foreground">{new Date(r.at).toLocaleString()}</span>
            </div>
          ))}
          {runs.data?.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No runs yet.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
