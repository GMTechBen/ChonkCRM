import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FormField {
  id: string;
  type: string;
  props: Record<string, unknown>;
}

let seq = 0;
export function makeField(type: string, props: Record<string, unknown> = {}): FormField {
  seq += 1;
  return { id: `f${Date.now().toString(36)}${seq}`, type, props };
}

interface PaletteItem { type: string; label: string; icon: React.ComponentType<{ className?: string }>; defaults?: Record<string, unknown> }

export function FormBuilder({
  fields, onChange, palette, renderPreview, renderInspector, selectedId, onSelect,
}: {
  fields: FormField[];
  onChange: (fields: FormField[]) => void;
  palette: PaletteItem[];
  renderPreview: (f: FormField) => React.ReactNode;
  renderInspector: (f: FormField, set: (props: Record<string, unknown>) => void) => React.ReactNode;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const selected = fields.find((f) => f.id === selectedId) ?? null;

  const add = (p: PaletteItem) => {
    const f = makeField(p.type, { ...(p.defaults ?? {}) });
    onChange([...fields, f]);
    onSelect(f.id);
  };
  const remove = (id: string) => onChange(fields.filter((f) => f.id !== id));
  const setProps = (props: Record<string, unknown>) =>
    onChange(fields.map((f) => (f.id === selectedId ? { ...f, props } : f)));
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      onChange(arrayMove(fields, fields.findIndex((f) => f.id === active.id), fields.findIndex((f) => f.id === over.id)));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[10rem_1fr_18rem]">
      <Card className="h-fit">
        <CardHeader className="p-3"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Fields</CardTitle></CardHeader>
        <CardContent className="space-y-1.5 p-3 pt-0">
          {palette.map((p) => (
            <Button key={p.type} variant="outline" size="sm" className="w-full justify-start" onClick={() => add(p)}>
              <p.icon className="h-4 w-4" /> {p.label}
            </Button>
          ))}
        </CardContent>
      </Card>

      <div className="rounded-xl border bg-muted/30 p-4">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
            <div className="mx-auto max-w-md space-y-2">
              {fields.map((f) => (
                <SortableField key={f.id} field={f} selected={f.id === selectedId}
                  onSelect={() => onSelect(f.id)} onDelete={() => remove(f.id)}>
                  {renderPreview(f)}
                </SortableField>
              ))}
              {fields.length === 0 && (
                <div className="flex flex-col items-center py-12 text-sm text-muted-foreground">
                  <Plus className="mb-2 h-5 w-5" /> Add fields from the left to build your form.
                </div>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <Card className="h-fit">
        <CardHeader className="p-3"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">{selected ? "Field settings" : "Settings"}</CardTitle></CardHeader>
        <CardContent className="p-3 pt-0">
          {selected ? renderInspector(selected, setProps) : <p className="text-sm text-muted-foreground">Select a field to edit it.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function SortableField({ field, selected, onSelect, onDelete, children }: {
  field: FormField; selected: boolean; onSelect: () => void; onDelete: () => void; children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("group relative rounded-lg border bg-background p-3 shadow-sm",
        selected ? "ring-2 ring-primary" : "hover:border-primary/50", isDragging && "opacity-50")}
      onClick={onSelect}>
      <div className="absolute -left-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100">
        <button {...attributes} {...listeners} className="cursor-grab rounded bg-muted p-1 text-muted-foreground" onClick={(e) => e.stopPropagation()}>
          <GripVertical className="h-4 w-4" />
        </button>
      </div>
      <button onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className="absolute right-2 top-2 rounded p-1 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      {children}
    </div>
  );
}
