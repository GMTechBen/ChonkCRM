import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, arrayMove, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical, Trash2, Heading, Type, MousePointerClick, Image as ImageIcon, Minus, MoveVertical, Eye, Trash,
} from "lucide-react";
import { api, type MsgTemplate } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { type Block, type BlockType, newBlock, renderBlock, renderEmail, fillTokens } from "@/components/email/blocks";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Heading, Type, MousePointerClick, Image: ImageIcon, Minus, MoveVertical,
};
const PALETTE: { type: BlockType; label: string; icon: string }[] = [
  { type: "heading", label: "Heading", icon: "Heading" },
  { type: "text", label: "Text", icon: "Type" },
  { type: "button", label: "Button", icon: "MousePointerClick" },
  { type: "image", label: "Image", icon: "Image" },
  { type: "divider", label: "Divider", icon: "Minus" },
  { type: "spacer", label: "Spacer", icon: "MoveVertical" },
];
const TOKENS = ["{{first_name}}", "{{last_name}}", "{{display_name}}", "{{email}}"];

function parseBlocks(t: MsgTemplate): Block[] {
  try {
    const d = t.design as unknown as { blocks?: Block[] };
    if (d?.blocks?.length) return d.blocks;
  } catch { /* ignore */ }
  return [newBlock("heading"), newBlock("text"), newBlock("button")];
}

function SortableBlock({ block, selected, onSelect, onDelete }: {
  block: Block; selected: boolean; onSelect: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group relative rounded-lg border bg-background p-1 transition-shadow",
        selected ? "ring-2 ring-primary" : "hover:border-primary/50",
        isDragging && "opacity-50 shadow-lg",
      )}
      onClick={onSelect}
    >
      <div className="absolute -left-3 top-1/2 flex -translate-y-1/2 opacity-0 group-hover:opacity-100">
        <button {...attributes} {...listeners} className="cursor-grab rounded bg-muted p-1 text-muted-foreground" onClick={(e) => e.stopPropagation()}>
          <GripVertical className="h-4 w-4" />
        </button>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className="absolute right-1 top-1 z-10 rounded p-1 text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      <div className="pointer-events-none p-2" dangerouslySetInnerHTML={{ __html: renderBlock(block) }} />
    </div>
  );
}

function Inspector({ block, onChange }: { block: Block; onChange: (props: Record<string, string>) => void }) {
  const set = (k: string, v: string) => onChange({ ...block.props, [k]: v });
  const alignField = (
    <div className="space-y-1.5">
      <Label>Alignment</Label>
      <div className="flex gap-1">
        {["left", "center", "right"].map((a) => (
          <Button key={a} size="sm" variant={block.props.align === a ? "default" : "outline"} className="flex-1 capitalize" onClick={() => set("align", a)}>{a}</Button>
        ))}
      </div>
    </div>
  );
  const tokenRow = (field: string) => (
    <div className="flex flex-wrap gap-1">
      {TOKENS.map((t) => (
        <Button key={t} size="sm" variant="secondary" className="h-6 px-1.5 font-mono text-[10px]"
          onClick={() => set(field, (block.props[field] || "") + " " + t)}>{t}</Button>
      ))}
    </div>
  );

  switch (block.type) {
    case "heading":
      return <div className="space-y-3"><div className="space-y-1.5"><Label>Text</Label><Input value={block.props.text} onChange={(e) => set("text", e.target.value)} />{tokenRow("text")}</div>{alignField}</div>;
    case "text":
      return <div className="space-y-3"><div className="space-y-1.5"><Label>Text</Label><Textarea rows={6} value={block.props.text} onChange={(e) => set("text", e.target.value)} />{tokenRow("text")}</div>{alignField}</div>;
    case "button":
      return <div className="space-y-3"><div className="space-y-1.5"><Label>Label</Label><Input value={block.props.label} onChange={(e) => set("label", e.target.value)} /></div><div className="space-y-1.5"><Label>URL</Label><Input value={block.props.url} onChange={(e) => set("url", e.target.value)} /></div>{alignField}</div>;
    case "image":
      return <div className="space-y-3"><div className="space-y-1.5"><Label>Image URL</Label><Input value={block.props.src} onChange={(e) => set("src", e.target.value)} placeholder="https://…" /></div><div className="space-y-1.5"><Label>Alt text</Label><Input value={block.props.alt} onChange={(e) => set("alt", e.target.value)} /></div>{alignField}</div>;
    case "spacer":
      return <div className="space-y-1.5"><Label>Height (px)</Label><Input type="number" value={block.props.size} onChange={(e) => set("size", e.target.value)} /></div>;
    default:
      return <p className="text-sm text-muted-foreground">No settings for this block.</p>;
  }
}

export function EmailBuilder({ template }: { template: MsgTemplate }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState(template.name);
  const [subject, setSubject] = useState(template.subject ?? "");
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(template));
  const [selectedId, setSelectedId] = useState<string | null>(blocks[0]?.id ?? null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const selected = blocks.find((b) => b.id === selectedId) ?? null;

  const save = useMutation({
    mutationFn: () => api.comms.updateTemplate(template.id, {
      name, subject, body: renderEmail(blocks), design: JSON.stringify({ blocks }),
    }),
    onSuccess: () => { toast.success("Email saved"); qc.invalidateQueries({ queryKey: ["templates"] }); qc.invalidateQueries({ queryKey: ["template", template.id] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const remove = useMutation({
    mutationFn: () => api.comms.deleteTemplate(template.id),
    onSuccess: () => { toast.success("Template deleted"); navigate("/comms"); },
  });

  const addBlock = (type: BlockType) => {
    const b = newBlock(type);
    setBlocks((prev) => [...prev, b]);
    setSelectedId(b.id);
  };
  const updateSelected = (props: Record<string, string>) =>
    setBlocks((prev) => prev.map((b) => (b.id === selectedId ? { ...b, props } : b)));
  const deleteBlock = (id: string) =>
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      setBlocks((prev) => {
        const oldI = prev.findIndex((b) => b.id === active.id);
        const newI = prev.findIndex((b) => b.id === over.id);
        return arrayMove(prev, oldI, newI);
      });
    }
  };

  const previewHtml = fillTokens(renderEmail(blocks));

  return (
    <DetailShell
      backTo="/comms"
      backLabel="Communications"
      title={name || "Email template"}
      badge={{ label: "email", variant: "secondary" }}
      actions={
        <>
          <Dialog>
            <DialogTrigger asChild><Button variant="outline"><Eye className="h-4 w-4" /> Preview</Button></DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader><DialogTitle>{fillTokens(subject) || "Preview"}</DialogTitle></DialogHeader>
              <div className="max-h-[70vh] overflow-auto rounded-md border bg-white" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </DialogContent>
          </Dialog>
          <Button variant="outline" onClick={() => remove.mutate()}><Trash className="h-4 w-4" /> Delete</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
        </>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label>Template name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-1.5"><Label>Subject line</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Welcome, {{first_name}}!" /></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[9rem_1fr_18rem]">
        {/* Palette */}
        <Card className="h-fit">
          <CardHeader className="p-3"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Blocks</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 p-3 pt-0">
            {PALETTE.map((p) => {
              const Icon = ICONS[p.icon];
              return (
                <Button key={p.type} variant="outline" size="sm" className="w-full justify-start" onClick={() => addBlock(p.type)}>
                  <Icon className="h-4 w-4" /> {p.label}
                </Button>
              );
            })}
          </CardContent>
        </Card>

        {/* Canvas */}
        <div className="rounded-xl border bg-muted/30 p-4">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <div className="mx-auto max-w-xl space-y-2">
                {blocks.map((b) => (
                  <SortableBlock key={b.id} block={b} selected={b.id === selectedId}
                    onSelect={() => setSelectedId(b.id)} onDelete={() => deleteBlock(b.id)} />
                ))}
                {blocks.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Add blocks from the left to build your email.</p>}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        {/* Inspector */}
        <Card className="h-fit">
          <CardHeader className="p-3"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">{selected ? `${selected.type} settings` : "Settings"}</CardTitle></CardHeader>
          <CardContent className="p-3 pt-0">
            {selected ? <Inspector block={selected} onChange={updateSelected} /> : <p className="text-sm text-muted-foreground">Select a block to edit it.</p>}
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}
