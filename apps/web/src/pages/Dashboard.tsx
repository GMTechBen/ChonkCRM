import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Plus, Save, RotateCcw, Pencil } from "lucide-react";
import { api, type DashWidget } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { DashboardGrid, nextSize } from "@/components/dashboard/DashboardGrid";
import { AddWidgetDialog } from "@/components/dashboard/AddWidgetDialog";
import { DEFAULT_LAYOUT, WIDGET_MAP, hasPerm, DashTimeframe } from "@/components/dashboard/registry";
import { cn } from "@/lib/utils";

const ytdDays = () => { const n = new Date(); return Math.max(1, Math.round((n.getTime() - new Date(n.getFullYear(), 0, 1).getTime()) / 86400000)); };
const TIMEFRAMES = [
  { key: "30", label: "30 days", days: 30, tf: "last 30 days" },
  { key: "90", label: "90 days", days: 90, tf: "last 90 days" },
  { key: "ytd", label: "YTD", days: ytdDays(), tf: "year to date" },
  { key: "365", label: "12 months", days: 365, tf: "last 12 months" },
  { key: "all", label: "All time", days: 0, tf: "all time" },
];

export function Dashboard() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const layout = useQuery({ queryKey: ["my-dashboard"], queryFn: api.dashboard.get });
  const [editing, setEditing] = useState(false);
  const [widgets, setWidgets] = useState<DashWidget[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [tfKey, setTfKey] = useState("30");
  const tf = TIMEFRAMES.find((t) => t.key === tfKey) ?? TIMEFRAMES[0];
  const initialized = useRef(false);

  const perms = me.data?.permissions ?? [];
  const permit = (list: DashWidget[]) => list.filter((w) => WIDGET_MAP[w.type] && hasPerm(perms, WIDGET_MAP[w.type].perm));
  const source = () => (layout.data?.customized ? layout.data.widgets : DEFAULT_LAYOUT);

  // Initialize once both the layout and the user's permissions are loaded.
  useEffect(() => {
    if (initialized.current || !layout.data || !me.data) return;
    initialized.current = true;
    setWidgets(permit(source()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.data, me.data]);

  const save = useMutation({
    mutationFn: () => api.dashboard.save(widgets),
    onSuccess: () => { setEditing(false); toast.success("Dashboard saved"); layout.refetch(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const reset = useMutation({
    mutationFn: () => api.dashboard.reset(),
    onSuccess: () => { setWidgets(permit(DEFAULT_LAYOUT)); setEditing(false); toast.success("Reset to default"); layout.refetch(); },
  });

  const cancel = () => { setWidgets(permit(source())); setEditing(false); };
  const onReorder = (ids: string[]) => setWidgets((ws) => ids.map((id) => ws.find((w) => w.id === id)!).filter(Boolean));
  const onRemove = (id: string) => setWidgets((ws) => ws.filter((w) => w.id !== id));
  const onResize = (id: string) => setWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, ...nextSize(w.w, w.h) } : w)));
  const onConfig = (id: string, config: Record<string, unknown>) => setWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, config } : w)));
  const onAdd = (type: string) => { const def = WIDGET_MAP[type]; setWidgets((ws) => (ws.some((w) => w.type === type) ? ws : [...ws, { id: type, type, w: def.w, h: def.h }])); setAddOpen(false); };

  return (
    <Layout>
      <PageHeader
        title="Dashboard"
        description={editing ? "Drag to rearrange · resize · remove · add widgets" : "Your organization at a glance."}
        actions={editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add widget</Button>
            <Button variant="ghost" size="sm" onClick={() => reset.mutate()} disabled={reset.isPending}><RotateCcw className="h-4 w-4" /> Reset</Button>
            <Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Customize</Button>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Time frame</span>
        <div className="flex rounded-lg border bg-card p-0.5 text-xs">
          {TIMEFRAMES.map((t) => (
            <button key={t.key} onClick={() => setTfKey(t.key)}
              className={cn("rounded-md px-2.5 py-1 font-medium transition-colors", tfKey === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">· period KPIs reflect this window; snapshot metrics (members, contacts) are current.</span>
      </div>

      <DashTimeframe.Provider value={{ days: tf.days, label: tf.tf }}>
        <DashboardGrid widgets={widgets} editing={editing} onReorder={onReorder} onRemove={onRemove} onResize={onResize} onConfig={onConfig} />
      </DashTimeframe.Provider>
      {widgets.length === 0 && (
        <div className="rounded-lg border border-dashed py-16 text-center text-muted-foreground">
          Your dashboard is empty. {editing ? "Add widgets to get started." : "Click Customize to add widgets."}
        </div>
      )}
      <AddWidgetDialog open={addOpen} onClose={() => setAddOpen(false)} existing={new Set(widgets.map((w) => w.type))} perms={perms} onAdd={onAdd} />
    </Layout>
  );
}
