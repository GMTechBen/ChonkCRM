import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  DndContext, PointerSensor, useSensor, useSensors, useDraggable, useDroppable, type DragEndEvent,
} from "@dnd-kit/core";
import { TrendingUp, DollarSign, Target, Trophy, Plus, GripVertical, ArrowRight } from "lucide-react";
import { api, money, type PipelineOpportunity, type OpportunityInput } from "@/lib/api";
import { FilterBar, applyFilters, type FilterField, type ActiveFilter } from "@/components/FilterBar";
import { InlineSelect } from "@/components/InlineSelect";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { ContactPicker } from "@/components/ContactPicker";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const STAGES = [
  { key: "identification", label: "Identification" },
  { key: "qualification", label: "Qualification" },
  { key: "cultivation", label: "Cultivation" },
  { key: "solicitation", label: "Solicitation" },
  { key: "stewardship", label: "Stewardship" },
];
const stageLabel = (k?: string | null) => STAGES.find((s) => s.key === k)?.label ?? k ?? "—";
const STAGE_OPTIONS = STAGES.map((s) => ({ value: s.key, label: s.label }));

function OppCard({ o, onOpen, onMove }: { o: PipelineOpportunity; onOpen: () => void; onMove: (stage: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: o.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 50 } : undefined;
  return (
    <div ref={setNodeRef} style={style} className={isDragging ? "opacity-60" : ""}>
      <Card className="group cursor-pointer transition-colors hover:border-primary/50">
        <CardContent className="p-3">
          <div className="flex items-start gap-1.5">
            <button {...attributes} {...listeners} className="mt-0.5 cursor-grab text-muted-foreground/50 hover:text-muted-foreground active:cursor-grabbing" aria-label="Drag">
              <GripVertical className="h-4 w-4" />
            </button>
            <button onClick={onOpen} className="min-w-0 flex-1 text-left">
              <p className="truncate text-sm font-medium">{o.title}</p>
              <p className="truncate text-xs text-muted-foreground">{o.contact_name}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-sm font-semibold">{money(o.amount_cents)}</span>
                <Badge variant="muted" className="text-[10px]">{o.probability}%</Badge>
              </div>
            </button>
          </div>
          <div className="mt-2 border-t pt-2" onClick={(e) => e.stopPropagation()}>
            <InlineSelect
              value={o.stage}
              options={STAGE_OPTIONS}
              onSave={(v) => onMove(v)}
              renderValue={(v) => <span className="text-xs text-muted-foreground">Stage · {stageLabel(v)}</span>}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Column({ stage, label, opps, onOpen, onMove }: { stage: string; label: string; opps: PipelineOpportunity[]; onOpen: (o: PipelineOpportunity) => void; onMove: (o: PipelineOpportunity, stage: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const total = opps.reduce((s, o) => s + o.amount_cents, 0);
  return (
    <div ref={setNodeRef} className={`flex w-72 shrink-0 flex-col rounded-lg border bg-muted/30 ${isOver ? "ring-2 ring-primary" : ""}`}>
      <div className="flex items-center justify-between border-b px-3 py-2.5">
        <div>
          <p className="text-sm font-semibold">{label}</p>
          <p className="text-xs text-muted-foreground">{opps.length} · {money(total)}</p>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2" style={{ minHeight: 120 }}>
        {opps.map((o) => <OppCard key={o.id} o={o} onOpen={() => onOpen(o)} onMove={(s) => onMove(o, s)} />)}
        {opps.length === 0 && <p className="px-2 py-6 text-center text-xs text-muted-foreground">Drop here</p>}
      </div>
    </div>
  );
}

export function Pipeline() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const board = useQuery({ queryKey: ["pipeline-board"], queryFn: api.pipeline.board });
  const summary = useQuery({ queryKey: ["pipeline-summary"], queryFn: api.pipeline.summary });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const [selected, setSelected] = useState<PipelineOpportunity | null>(null);
  const detail = useQuery({ queryKey: ["opportunity", selected?.id], queryFn: () => api.pipeline.get(selected!.id), enabled: !!selected });

  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api.pipeline.move(id, stage),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pipeline-board"] }); qc.invalidateQueries({ queryKey: ["pipeline-summary"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Move failed"),
  });

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const allOpps = useMemo(() => (board.data?.columns ?? []).flatMap((c) => c.opportunities), [board.data]);
  const filterFields = useMemo<FilterField<PipelineOpportunity>[]>(() => {
    const owners = new Map<string, string>();
    for (const o of allOpps) if (o.owner_id && o.owner_name) owners.set(o.owner_id, o.owner_name);
    return [{ key: "owner", label: "Owner", options: [...owners].map(([id, name]) => ({ value: id, label: name })), getValue: (o) => o.owner_id }];
  }, [allOpps]);
  const columns = useMemo(() => {
    const cols = board.data?.columns ?? STAGES.map((st) => ({ stage: st.key, label: st.label, opportunities: [] as PipelineOpportunity[] }));
    return cols.map((c) => ({ ...c, opportunities: applyFilters(c.opportunities, filters, filterFields) }));
  }, [board.data, filters, filterFields]);

  const onDragEnd = (e: DragEndEvent) => {
    const id = String(e.active.id);
    const overStage = e.over?.id ? String(e.over.id) : null;
    if (!overStage) return;
    const col = board.data?.columns.find((c) => c.opportunities.some((o) => o.id === id));
    if (col && col.stage !== overStage) move.mutate({ id, stage: overStage });
  };

  const s = summary.data;
  return (
    <Layout>
      <PageHeader title="Pipeline" description="Major-gift moves management"
        actions={<NewOpportunity onCreated={(o) => { qc.invalidateQueries({ queryKey: ["pipeline-board"] }); qc.invalidateQueries({ queryKey: ["pipeline-summary"] }); setSelected(o); }} />}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Open opportunities" value={String(s?.open_count ?? 0)} icon={Target} />
        <KpiTile label="Open pipeline" value={money(s?.open_cents ?? 0)} icon={DollarSign} />
        <KpiTile label="Weighted (expected)" value={money(s?.weighted_cents ?? 0)} icon={TrendingUp} accent="text-emerald-600" />
        <KpiTile label="Won this year" value={money(s?.won_ytd_cents ?? 0)} sub={`${s?.won_count ?? 0} closed-won`} icon={Trophy} accent="text-amber-600" />
      </div>

      <FilterBar fields={filterFields} filters={filters} onChange={setFilters} />

      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-4">
          {columns.map((c) => (
            <Column key={c.stage} stage={c.stage} label={c.label} opps={c.opportunities} onOpen={setSelected}
              onMove={(o, stage) => move.mutate({ id: o.id, stage })} />
          ))}
        </div>
      </DndContext>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {detail.data && <OpportunityDetail o={detail.data} onChanged={() => { qc.invalidateQueries({ queryKey: ["pipeline-board"] }); qc.invalidateQueries({ queryKey: ["pipeline-summary"] }); qc.invalidateQueries({ queryKey: ["opportunity", detail.data!.id] }); }} onGotoContact={(cid) => navigate(`/contacts/${cid}`)} />}
        </SheetContent>
      </Sheet>
    </Layout>
  );
}

function OpportunityDetail({ o, onChanged, onGotoContact }: { o: PipelineOpportunity; onChanged: () => void; onGotoContact: (cid: string) => void }) {
  const [note, setNote] = useState("");
  const move = useMutation({
    mutationFn: (stage: string) => api.pipeline.move(o.id, stage, note),
    onSuccess: () => { setNote(""); onChanged(); toast.success("Updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <>
      <SheetHeader>
        <SheetTitle>{o.title}</SheetTitle>
      </SheetHeader>
      <div className="mt-4 space-y-5">
        <button onClick={() => onGotoContact(o.contact_id)} className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          {o.contact_name} <ArrowRight className="h-3 w-3" />
        </button>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div><p className="text-xs text-muted-foreground">Ask amount</p><p className="text-lg font-semibold">{money(o.amount_cents)}</p></div>
          <div><p className="text-xs text-muted-foreground">Probability</p><p className="text-lg font-semibold">{o.probability}%</p></div>
          <div><p className="text-xs text-muted-foreground">Stage</p><Badge className="capitalize">{stageLabel(o.stage)}</Badge></div>
          <div><p className="text-xs text-muted-foreground">Status</p><Badge variant={o.status === "won" ? "success" : o.status === "lost" ? "destructive" : "muted"} dot className="capitalize">{o.status}</Badge></div>
          {o.owner_name && <div><p className="text-xs text-muted-foreground">Owner</p><p>{o.owner_name}</p></div>}
          {o.expected_close && <div><p className="text-xs text-muted-foreground">Expected close</p><p>{new Date(o.expected_close).toLocaleDateString()}</p></div>}
        </div>
        {o.next_action && <div className="rounded-md border bg-muted/40 p-3 text-sm"><p className="text-xs font-medium text-muted-foreground">Next action</p><p>{o.next_action}{o.next_action_date ? ` · ${new Date(o.next_action_date).toLocaleDateString()}` : ""}</p></div>}

        <div className="space-y-2">
          <Label className="text-xs">Log a move / advance stage</Label>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note about this move…" rows={2} />
          <div className="flex flex-wrap gap-1.5">
            {STAGES.map((st) => (
              <Button key={st.key} size="sm" variant={st.key === o.stage ? "default" : "outline"} onClick={() => move.mutate(st.key)} disabled={move.isPending}>
                {st.label}
              </Button>
            ))}
          </div>
          <div className="flex gap-1.5 pt-1">
            <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => move.mutate("won")} disabled={move.isPending}>Mark won</Button>
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => move.mutate("lost")} disabled={move.isPending}>Mark lost</Button>
          </div>
        </div>

        {o.moves && o.moves.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-medium">Move history</p>
            <ol className="space-y-2 border-l pl-4">
              {o.moves.map((m, i) => (
                <li key={i} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-primary" />
                  <p>{m.from_stage ? `${stageLabel(m.from_stage)} → ` : ""}<span className="font-medium">{stageLabel(m.to_stage)}</span></p>
                  {m.note && <p className="text-xs text-muted-foreground">{m.note}</p>}
                  <p className="text-[11px] text-muted-foreground">{new Date(m.at).toLocaleString()}{m.actor ? ` · ${m.actor}` : ""}</p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </>
  );
}

function NewOpportunity({ onCreated }: { onCreated: (o: PipelineOpportunity) => void }) {
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [probability, setProbability] = useState("25");
  const [stage, setStage] = useState("identification");
  const [nextAction, setNextAction] = useState("");
  const create = useMutation({
    mutationFn: () => {
      const body: OpportunityInput = {
        contact_id: contact!.id, title, stage,
        amount_cents: Math.round(parseFloat(amount || "0") * 100),
        probability: parseInt(probability || "0", 10), next_action: nextAction,
      };
      return api.pipeline.create(body);
    },
    onSuccess: (o) => { setOpen(false); setContact(null); setTitle(""); setAmount(""); setProbability("25"); setStage("identification"); setNextAction(""); onCreated(o); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New opportunity</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>New opportunity</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Prospect</Label><ContactPicker value={contact} onChange={setContact} /></div>
          <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Major gift ask" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Ask amount ($)</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10000" /></div>
            <div><Label>Probability (%)</Label><Input type="number" value={probability} onChange={(e) => setProbability(e.target.value)} /></div>
          </div>
          <div>
            <Label>Stage</Label>
            <Select value={stage} onValueChange={setStage}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{STAGES.map((st) => <SelectItem key={st.key} value={st.key}>{st.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Next action</Label><Input value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="Schedule intro call" /></div>
        </div>
        <DialogFooter>
          <Button onClick={() => create.mutate()} disabled={!contact || !title || create.isPending}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
