import { useState } from "react";
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Maximize2, Settings2, X } from "lucide-react";
import { type DashWidget } from "@/lib/api";
import { WIDGET_MAP } from "./registry";
import { WidgetSettingsDialog } from "./WidgetSettingsDialog";
import { cn } from "@/lib/utils";

// Static class maps so Tailwind sees literal classes.
const COL: Record<number, string> = {
  1: "lg:col-span-1",
  2: "sm:col-span-2 lg:col-span-2",
  3: "sm:col-span-2 lg:col-span-3",
  4: "sm:col-span-2 lg:col-span-4",
};
const ROW: Record<number, string> = { 1: "row-span-1", 2: "row-span-2", 3: "row-span-3", 4: "row-span-4" };

export const SIZES = [{ w: 1, h: 1 }, { w: 2, h: 3 }, { w: 2, h: 4 }, { w: 4, h: 3 }];
export function nextSize(w: number, h: number) {
  const i = SIZES.findIndex((s) => s.w === w && s.h === h);
  return SIZES[(i + 1) % SIZES.length];
}

const GRID = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 auto-rows-[5.5rem] gap-4";
const cellCls = (w: DashWidget) => cn(COL[w.w] ?? COL[2], ROW[w.h] ?? ROW[3]);

function SortableWidget({ w, onRemove, onResize, onConfig }: {
  w: DashWidget; onRemove: (id: string) => void; onResize: (id: string) => void; onConfig: (id: string, c: Record<string, unknown>) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: w.id });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const def = WIDGET_MAP[w.type];
  if (!def) return null;
  const hasSettings = !!def.settings?.length;
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn(cellCls(w), isDragging && "z-10 opacity-60")}>
      <div className="group relative h-full rounded-xl ring-2 ring-dashed ring-primary/30">
        <div className="absolute right-1.5 top-1.5 z-20 flex items-center gap-0.5 rounded-md border bg-background/95 p-0.5 shadow-sm">
          <button {...attributes} {...listeners} className="cursor-grab rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing" title="Drag"><GripVertical className="h-3.5 w-3.5" /></button>
          {hasSettings && <button onClick={() => setSettingsOpen(true)} className="rounded p-1 text-muted-foreground hover:bg-accent" title="Settings"><Settings2 className="h-3.5 w-3.5" /></button>}
          <button onClick={() => onResize(w.id)} className="rounded p-1 text-muted-foreground hover:bg-accent" title="Resize"><Maximize2 className="h-3.5 w-3.5" /></button>
          <button onClick={() => onRemove(w.id)} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive" title="Remove"><X className="h-3.5 w-3.5" /></button>
        </div>
        <div className="pointer-events-none h-full">
          <def.Component config={w.config ?? {}} />
        </div>
      </div>
      {hasSettings && (
        <WidgetSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} title={`${def.title} settings`}
          settings={def.settings!} config={w.config ?? {}} onChange={(c) => onConfig(w.id, c)} />
      )}
    </div>
  );
}

export function DashboardGrid({ widgets, editing, onReorder, onRemove, onResize, onConfig }: {
  widgets: DashWidget[];
  editing: boolean;
  onReorder: (ids: string[]) => void;
  onRemove: (id: string) => void;
  onResize: (id: string) => void;
  onConfig: (id: string, c: Record<string, unknown>) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  if (!editing) {
    return (
      <div className={GRID}>
        {widgets.map((w) => {
          const def = WIDGET_MAP[w.type];
          if (!def) return null;
          return <div key={w.id} className={cellCls(w)}><def.Component config={w.config ?? {}} /></div>;
        })}
      </div>
    );
  }

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      const ids = widgets.map((w) => w.id);
      onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={widgets.map((w) => w.id)} strategy={rectSortingStrategy}>
        <div className={GRID}>
          {widgets.map((w) => <SortableWidget key={w.id} w={w} onRemove={onRemove} onResize={onResize} onConfig={onConfig} />)}
        </div>
      </SortableContext>
    </DndContext>
  );
}
