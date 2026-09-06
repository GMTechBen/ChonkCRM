import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2, Zap, Mail, MessageSquare, Hash, Clock, Tag, Plus, ArrowDown } from "lucide-react";
import { api, type Journey, type JourneyStep } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

const KIND_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; color: string }> = {
  email: { label: "Send email", icon: Mail, color: "text-blue-600" },
  sms: { label: "Send SMS", icon: MessageSquare, color: "text-emerald-600" },
  slack: { label: "Post to Slack", icon: Hash, color: "text-violet-600" },
  wait: { label: "Wait", icon: Clock, color: "text-amber-600" },
  tag: { label: "Add tag", icon: Tag, color: "text-muted-foreground" },
};

function stepSummary(s: JourneyStep, templates: { id: string; name: string }[], tags: { id: string; label: string }[]) {
  const c = s.config as Record<string, unknown>;
  switch (s.kind) {
    case "email":
    case "sms": return templates.find((t) => t.id === c.template_id)?.name ?? "no template selected";
    case "wait": { const secs = Number(c.seconds || 0); const days = Math.round(secs / 86400); return days >= 1 ? `${days} day${days === 1 ? "" : "s"}` : `${Math.round(secs / 3600)} hours`; }
    case "tag": return tags.find((t) => t.id === c.tag_id)?.label ?? "no tag selected";
    case "slack": return String(c.text || "no message");
    default: return "";
  }
}

function SortableStep({ step, index, selected, summary, onSelect, onDelete }: {
  step: JourneyStep; index: number; selected: boolean; summary: string; onSelect: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.id });
  const meta = KIND_META[step.kind] ?? { label: step.kind, icon: Zap, color: "" };
  const Icon = meta.icon;
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex w-full items-center gap-3 rounded-lg border bg-background p-3 shadow-sm",
        selected ? "ring-2 ring-primary" : "hover:border-primary/50", isDragging && "opacity-50")}
      onClick={onSelect}>
      <button {...attributes} {...listeners} className="cursor-grab text-muted-foreground" onClick={(e) => e.stopPropagation()}>
        <GripVertical className="h-4 w-4" />
      </button>
      <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg bg-accent", meta.color)}><Icon className="h-4 w-4" /></div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{index + 1}. {meta.label}</p>
        <p className="truncate text-xs text-muted-foreground">{summary}</p>
      </div>
      <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="text-muted-foreground hover:text-destructive">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

export function JourneyBuilder() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const journey = useQuery({ queryKey: ["journey", id], queryFn: () => api.comms.getJourney(id) });
  const enrollments = useQuery({ queryKey: ["journey-enrollments", id], queryFn: () => api.comms.journeyEnrollments(id) });
  const deleteJourney = useMutation({
    mutationFn: () => api.comms.deleteJourney(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journeys"] }); toast.success("Journey deleted"); navigate("/comms"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const unenroll = useMutation({
    mutationFn: (contactId: string) => api.comms.unenroll(id, contactId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journey-enrollments", id] }); toast.success("Unenrolled"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const templatesQ = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });
  const tagsQ = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const j: Journey | undefined = journey.data;
  const steps = j?.steps ?? [];
  const templates = templatesQ.data ?? [];
  const tags = tagsQ.data ?? [];
  const selected = steps.find((s) => s.id === selectedId) ?? null;
  const invalidate = () => qc.invalidateQueries({ queryKey: ["journey", id] });

  const addStep = useMutation({
    mutationFn: (kind: string) => api.comms.addStep(id, kind, kind === "wait" ? { seconds: 86400 } : {}),
    onSuccess: (st) => { invalidate(); setSelectedId(st.id); },
  });
  const updateStep = useMutation({
    mutationFn: (p: { sid: string; kind: string; config: Record<string, unknown> }) => api.comms.updateStep(id, p.sid, p.kind, p.config),
    onSuccess: () => { toast.success("Step saved"); invalidate(); },
  });
  const deleteStep = useMutation({
    mutationFn: (sid: string) => api.comms.deleteStep(id, sid),
    onSuccess: () => { invalidate(); setSelectedId(null); },
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.comms.reorderSteps(id, ids),
    onSuccess: invalidate,
  });

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      const oldI = steps.findIndex((s) => s.id === active.id);
      const newI = steps.findIndex((s) => s.id === over.id);
      reorder.mutate(arrayMove(steps, oldI, newI).map((s) => s.id));
    }
  };

  return (
    <DetailShell backTo="/comms" backLabel="Communications" loading={journey.isLoading}
      title={j?.name ?? "Journey"}
      badge={j ? { label: j.trigger_event ? `on ${j.trigger_event}` : "manual", variant: "muted" } : undefined}
      actions={<Button variant="destructive" size="sm" onClick={() => { if (confirm("Delete this journey and all its enrollments?")) deleteJourney.mutate(); }} disabled={deleteJourney.isPending}><Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete</Button>}
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        {/* Flow canvas */}
        <div className="rounded-xl border bg-muted/30 p-6">
          <div className="mx-auto max-w-md space-y-2">
            <div className="flex items-center gap-3 rounded-lg border border-dashed bg-background p-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Zap className="h-4 w-4" /></div>
              <div><p className="text-sm font-medium">Trigger</p><p className="text-xs text-muted-foreground">{j?.trigger_event ? `Event: ${j.trigger_event}` : "Manual / event enrollment"}</p></div>
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={steps.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                {steps.map((s, i) => (
                  <div key={s.id}>
                    <div className="flex justify-center py-1"><ArrowDown className="h-4 w-4 text-muted-foreground" /></div>
                    <SortableStep step={s} index={i} selected={s.id === selectedId}
                      summary={stepSummary(s, templates, tags)}
                      onSelect={() => setSelectedId(s.id)} onDelete={() => deleteStep.mutate(s.id)} />
                  </div>
                ))}
              </SortableContext>
            </DndContext>
            <div className="flex justify-center py-1"><ArrowDown className="h-4 w-4 text-muted-foreground" /></div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="w-full border-dashed"><Plus className="h-4 w-4" /> Add step</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56">
                {Object.entries(KIND_META).map(([kind, m]) => (
                  <DropdownMenuItem key={kind} onClick={() => addStep.mutate(kind)}>
                    <m.icon className={cn("h-4 w-4", m.color)} /> {m.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Inspector */}
        <Card className="h-fit">
          <CardHeader className="p-4"><CardTitle className="text-sm">{selected ? KIND_META[selected.kind]?.label ?? selected.kind : "Step settings"}</CardTitle></CardHeader>
          <CardContent className="p-4 pt-0">
            {!selected ? (
              <p className="text-sm text-muted-foreground">Select a step to configure it, or add one from the canvas.</p>
            ) : (
              <StepInspector key={selected.id} step={selected} templates={templates} tags={tags}
                onSave={(kind, config) => updateStep.mutate({ sid: selected.id, kind, config })}
                saving={updateStep.isPending} />
            )}
          </CardContent>
        </Card>

        <Card className="h-fit lg:col-start-2">
          <CardHeader className="p-4"><CardTitle className="text-sm">Enrollments ({enrollments.data?.length ?? 0})</CardTitle></CardHeader>
          <CardContent className="p-4 pt-0">
            {(enrollments.data?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No one enrolled yet.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {enrollments.data!.slice(0, 30).map((e) => (
                  <li key={e.contact_id} className="group flex items-center justify-between gap-2">
                    <Link to={`/contacts/${e.contact_id}`} className="truncate text-primary hover:underline">{e.contact_name}</Link>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs text-muted-foreground">{e.status === "active" ? `step ${e.current_step + 1}` : e.status}</span>
                      {e.status === "active" && <button onClick={() => unenroll.mutate(e.contact_id)} className="opacity-0 transition group-hover:opacity-100" title="Unenroll"><Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}

function StepInspector({ step, templates, tags, onSave, saving }: {
  step: JourneyStep;
  templates: { id: string; name: string; channel: string }[];
  tags: { id: string; label: string }[];
  onSave: (kind: string, config: Record<string, unknown>) => void;
  saving: boolean;
}) {
  const [config, setConfig] = useState<Record<string, unknown>>(step.config || {});
  const set = (k: string, v: unknown) => setConfig((c) => ({ ...c, [k]: v }));
  const waitDays = Math.round(Number(config.seconds || 0) / 86400) || 1;

  return (
    <div className="space-y-4">
      {(step.kind === "email" || step.kind === "sms") && (
        <div className="space-y-1.5">
          <Label>Template</Label>
          <Select value={(config.template_id as string) || ""} onValueChange={(v) => set("template_id", v)}>
            <SelectTrigger><SelectValue placeholder="Choose template…" /></SelectTrigger>
            <SelectContent>
              {templates.filter((t) => t.channel === step.kind).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {step.kind === "wait" && (
        <div className="space-y-1.5">
          <Label>Wait duration (days)</Label>
          <Input type="number" min={1} value={waitDays} onChange={(e) => set("seconds", Math.max(1, Number(e.target.value)) * 86400)} />
        </div>
      )}
      {step.kind === "tag" && (
        <div className="space-y-1.5">
          <Label>Tag</Label>
          <Select value={(config.tag_id as string) || ""} onValueChange={(v) => set("tag_id", v)}>
            <SelectTrigger><SelectValue placeholder="Choose tag…" /></SelectTrigger>
            <SelectContent>{tags.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      {step.kind === "slack" && (
        <>
          <div className="space-y-1.5"><Label>Webhook URL</Label><Input value={(config.webhook_url as string) || ""} onChange={(e) => set("webhook_url", e.target.value)} placeholder="https://hooks.slack.com/…" /></div>
          <div className="space-y-1.5"><Label>Message</Label><Input value={(config.text as string) || ""} onChange={(e) => set("text", e.target.value)} /></div>
        </>
      )}
      <Button className="w-full" onClick={() => onSave(step.kind, config)} disabled={saving}>{saving ? "Saving…" : "Save step"}</Button>
    </div>
  );
}
