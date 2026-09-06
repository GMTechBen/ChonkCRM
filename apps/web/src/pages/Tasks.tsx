import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, CircleAlert, CalendarDays, Clock, Trash2 } from "lucide-react";
import { api, type Task } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/sonner";
import { InlineSelect } from "@/components/InlineSelect";

const priorityVariant: Record<string, "destructive" | "warning" | "muted"> = { high: "destructive", normal: "warning", low: "muted" };
const PRIORITY_OPTIONS = [{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }];

function TaskRow({ t, onDone, onSetPriority, onDelete }: { t: Task; onDone: (id: string) => void; onSetPriority: (id: string, priority: string) => void; onDelete: (id: string) => void }) {
  const done = t.status !== "open";
  return (
    <div className="group flex items-center gap-3 py-2">
      <Checkbox checked={done} onCheckedChange={() => !done && onDone(t.id)} />
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium", done && "text-muted-foreground line-through")}>{t.title}</p>
        {t.contact_id && <Link to={`/contacts/${t.contact_id}`} className="text-xs text-primary hover:underline">{t.contact_name}</Link>}
      </div>
      <InlineSelect
        value={t.priority}
        options={PRIORITY_OPTIONS}
        onSave={(v) => onSetPriority(t.id, v)}
        renderValue={(v) => v && v !== "normal"
          ? <Badge variant={priorityVariant[v] ?? "muted"} dot className="capitalize">{v}</Badge>
          : <span className="text-xs text-muted-foreground">Normal</span>}
      />
      {t.due_date && <span className="w-24 text-right text-xs text-muted-foreground">{new Date(t.due_date).toLocaleDateString()}</span>}
      <button onClick={() => onDelete(t.id)} className="opacity-0 transition group-hover:opacity-100" title="Delete task">
        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
      </button>
    </div>
  );
}

export function Tasks() {
  const qc = useQueryClient();
  const updateTaskPriority = useMutation({
    mutationFn: ({ id, priority }: { id: string; priority: string }) => api.tasks.update(id, { priority }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const [scope, setScope] = useState("mine");
  const tasksQ = useQuery({ queryKey: ["tasks", scope], queryFn: () => api.tasks.list(scope === "mine" ? "mine=true" : "") });
  const counts = useQuery({ queryKey: ["task-counts"], queryFn: api.tasks.myCounts });

  const del = useMutation({
    mutationFn: (id: string) => api.tasks.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["task-counts"] }); toast.success("Task deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const complete = useMutation({
    mutationFn: (id: string) => api.tasks.complete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["task-counts"] }); },
  });

  const [params] = useSearchParams();
  const [open, setOpen] = useState(params.get("new") === "1");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("normal");
  const [due, setDue] = useState("");
  const create = useMutation({
    mutationFn: () => api.tasks.create({ title, priority, due_date: due }),
    onSuccess: () => { setTitle(""); setDue(""); setPriority("normal"); setOpen(false); qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["task-counts"] }); toast.success("Task created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const groups = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const g = { overdue: [] as Task[], today: [] as Task[], upcoming: [] as Task[], done: [] as Task[] };
    for (const t of tasksQ.data ?? []) {
      if (t.status !== "open") { g.done.push(t); continue; }
      if (!t.due_date) { g.upcoming.push(t); continue; }
      const d = new Date(t.due_date); d.setHours(0, 0, 0, 0);
      if (d < today) g.overdue.push(t);
      else if (d.getTime() === today.getTime()) g.today.push(t);
      else g.upcoming.push(t);
    }
    return g;
  }, [tasksQ.data]);

  const section = (title: string, items: Task[], icon?: React.ReactNode) => items.length > 0 && (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="flex items-center gap-2 text-sm">{icon}{title} <span className="text-muted-foreground">({items.length})</span></CardTitle></CardHeader>
      <CardContent className="divide-y">{items.map((t) => <TaskRow key={t.id} t={t} onDone={complete.mutate} onSetPriority={(id, priority) => updateTaskPriority.mutate({ id, priority })} onDelete={del.mutate} />)}</CardContent>
    </Card>
  );

  return (
    <Layout>
      <PageHeader title="Tasks" description="Your to-dos & reminders"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New task</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New task</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call Dana about renewal" autoFocus /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Priority</Label>
                    <Select value={priority} onValueChange={setPriority}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{["low", "normal", "high"].map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent>
                    </Select></div>
                  <div className="space-y-1.5"><Label>Due date</Label><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
                </div>
              </div>
              <DialogFooter><Button disabled={!title || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <KpiTile label="Open" value={counts.data ? String(counts.data.open) : "…"} icon={Clock} />
        <KpiTile label="Overdue" value={counts.data ? String(counts.data.overdue) : "…"} icon={CircleAlert} accent="text-destructive" />
        <KpiTile label="Due today" value={counts.data ? String(counts.data.due_today) : "…"} icon={CalendarDays} accent="text-amber-600" />
      </div>

      <Tabs value={scope} onValueChange={setScope} className="mb-4">
        <TabsList><TabsTrigger value="mine">My tasks</TabsTrigger><TabsTrigger value="all">All tasks</TabsTrigger></TabsList>
      </Tabs>

      <div className="space-y-4">
        {section("Overdue", groups.overdue, <CircleAlert className="h-4 w-4 text-destructive" />)}
        {section("Due today", groups.today, <CalendarDays className="h-4 w-4 text-amber-600" />)}
        {section("Upcoming", groups.upcoming, <Clock className="h-4 w-4 text-muted-foreground" />)}
        {section("Completed", groups.done)}
        {(tasksQ.data?.length ?? 0) === 0 && !tasksQ.isLoading && (
          <Card><CardContent className="py-12 text-center text-muted-foreground">No tasks — create one to get started.</CardContent></Card>
        )}
      </div>
    </Layout>
  );
}
