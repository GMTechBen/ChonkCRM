import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Layers, Play, Eye, Trash2, ArrowUp, ArrowDown, ChevronLeft } from "lucide-react";
import { api, type TierLevel, type TierResult } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { ConditionBuilder } from "@/components/ConditionBuilder";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

export function TierLadders() {
  const qc = useQueryClient();
  const ladders = useQuery({ queryKey: ["tier-ladders"], queryFn: api.tiers.list });
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [dialog, setDialog] = useState(false);

  const create = useMutation({
    mutationFn: () => api.tiers.create({ name: newName }),
    onSuccess: (l) => { setDialog(false); setNewName(""); qc.invalidateQueries({ queryKey: ["tier-ladders"] }); setOpenId(l.id); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  if (openId) return <LadderEditor id={openId} onBack={() => { setOpenId(null); qc.invalidateQueries({ queryKey: ["tier-ladders"] }); }} />;

  return (
    <Layout>
      <PageHeader title="Donor Levels" description="Auto-assign membership tiers by giving. Each level has a condition; the highest match wins, and lapsed donors drop down."
        actions={
          <Dialog open={dialog} onOpenChange={setDialog}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New ladder</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New tier ladder</DialogTitle></DialogHeader>
              <div><Label>Name</Label><Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Donor Levels" /></div>
              <DialogFooter><Button onClick={() => create.mutate()} disabled={!newName || create.isPending}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />
      <div className="space-y-3">
        {(ladders.data ?? []).map((l) => (
          <Card key={l.id} className="cursor-pointer transition-colors hover:border-primary/50" onClick={() => setOpenId(l.id)}>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-primary"><Layers className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="font-medium">{l.name}</span><Badge variant={l.is_active ? "success" : "muted"}>{l.is_active ? "Active" : "Paused"}</Badge></div>
                <p className="text-sm text-muted-foreground">{l.levels.length} levels: {l.levels.map((lv) => lv.name).join(" › ") || "none yet"}</p>
              </div>
            </CardContent>
          </Card>
        ))}
        {ladders.data?.length === 0 && (
          <Card><CardContent className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
            <Layers className="h-8 w-8" /><p>No tier ladders yet. Create one to auto-assign donor levels by giving.</p>
          </CardContent></Card>
        )}
      </div>
    </Layout>
  );
}

function LadderEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const ladder = useQuery({ queryKey: ["tier-ladder", id], queryFn: () => api.tiers.get(id) });
  const types = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const [result, setResult] = useState<TierResult | null>(null);
  const [resultKind, setResultKind] = useState<"preview" | "reconcile" | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["tier-ladder", id] });
  const addLevel = useMutation({
    mutationFn: () => api.tiers.addLevel(id, { name: "New level", position: (ladder.data?.levels.length ?? 0), filter: {} }),
    onSuccess: refresh,
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.tiers.reorder(id, ids),
    onSuccess: refresh,
  });
  const moveLevel = (index: number, dir: number) => {
    const ids = (ladder.data?.levels ?? []).map((lv) => lv.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    reorder.mutate(ids);
  };
  const preview = useMutation({ mutationFn: () => api.tiers.preview(id), onSuccess: (r) => { setResult(r); setResultKind("preview"); } });
  const reconcile = useMutation({
    mutationFn: () => api.tiers.reconcile(id),
    onSuccess: (r) => { setResult(r); setResultKind("reconcile"); toast.success(`Reconciled — ${r.changed} membership change${r.changed === 1 ? "" : "s"}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const l = ladder.data;
  if (!l) return <Layout><div className="p-6 text-muted-foreground">Loading…</div></Layout>;

  const countFor = (levelId: string) => result?.counts.find((c) => c.level_id === levelId)?.count;

  return (
    <Layout>
      <button onClick={onBack} className="mb-3 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" /> Donor Levels</button>
      <PageHeader title={l.name} description="Evaluated top→bottom; a contact gets the highest level they match (mark a floor level as default). Preview & Reconcile use saved levels — save your edits first."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => preview.mutate()} disabled={preview.isPending}><Eye className="h-4 w-4" /> Preview</Button>
            <Button onClick={() => reconcile.mutate()} disabled={reconcile.isPending}><Play className="h-4 w-4" /> Reconcile now</Button>
          </div>
        }
      />

      {result && (
        <Card className="mb-4">
          <CardHeader><CardTitle className="text-base">{resultKind === "reconcile" ? `Reconciled — ${result.changed} changed` : "Preview"}</CardTitle>
            <CardDescription>How contacts sort into levels</CardDescription></CardHeader>
          <CardContent className="flex flex-wrap gap-4">
            {result.counts.map((c) => <div key={c.level_id} className="text-center"><p className="text-2xl font-semibold">{c.count}</p><p className="text-xs text-muted-foreground">{c.name}</p></div>)}
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {l.levels.map((lv, i) => (
          <LevelCard key={lv.id} level={lv} index={i} total={l.levels.length} types={types.data ?? []} count={countFor(lv.id)} onChanged={refresh} onMove={moveLevel} />
        ))}
        <Button variant="outline" onClick={() => addLevel.mutate()}><Plus className="h-4 w-4" /> Add level</Button>
      </div>
    </Layout>
  );
}

function LevelCard({ level, index, total, types, count, onChanged, onMove }: {
  level: TierLevel; index: number; total: number; types: { id: string; name: string }[]; count?: number; onChanged: () => void; onMove: (index: number, dir: number) => void;
}) {
  const [name, setName] = useState(level.name);
  const [typeId, setTypeId] = useState(level.membership_type_id ?? "");
  const [isDefault, setIsDefault] = useState(level.is_default);
  const [filter, setFilter] = useState<Record<string, unknown>>(level.filter ?? {});
  const [dirty, setDirty] = useState(false);
  const firstFilterEmit = useRef(true);
  const onFilter = (f: Record<string, unknown>) => {
    setFilter(f);
    if (firstFilterEmit.current) firstFilterEmit.current = false; // ignore ConditionBuilder's mount emit
    else setDirty(true);
  };

  const save = useMutation({
    mutationFn: () => api.tiers.updateLevel(level.id, { name, position: index, filter, membership_type_id: typeId, is_default: isDefault }),
    onSuccess: () => { toast.success("Level saved"); setDirty(false); onChanged(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const del = useMutation({ mutationFn: () => api.tiers.deleteLevel(level.id), onSuccess: onChanged });

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-xs font-semibold">{index + 1}</span>
          <Input className="w-40" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} placeholder="Level name" />
          <Select value={typeId} onValueChange={(v) => { setTypeId(v); setDirty(true); }}>
            <SelectTrigger className="w-52"><SelectValue placeholder="Assign membership tier…" /></SelectTrigger>
            <SelectContent>{types.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
          </Select>
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground"><Checkbox checked={isDefault} onCheckedChange={(v) => { setIsDefault(!!v); setDirty(true); }} /> Default floor</label>
          {dirty && <Badge variant="warning">Unsaved</Badge>}
          {count !== undefined && <Badge variant="muted">{count} contacts</Badge>}
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" disabled={index === total - 1} onClick={() => onMove(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => del.mutate()}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
        {isDefault ? (
          <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">Floor level — assigned to on-ladder contacts who match no higher level. No condition needed.</p>
        ) : (
          <div className="rounded-md border p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Qualifies when (all match)</p>
            <ConditionBuilder value={level.filter ?? {}} onChange={onFilter} />
          </div>
        )}
        <div className="flex justify-end">
          <Button size="sm" variant={dirty ? "default" : "outline"} onClick={() => save.mutate()} disabled={save.isPending || !dirty}>
            {dirty ? "Save level" : "Saved"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
