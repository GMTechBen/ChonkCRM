import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Award, Trash2, RefreshCw } from "lucide-react";
import { api, type BadgeDef } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const CRITERIA_TYPES = [
  { value: "manual", label: "Manual (staff awards)" },
  { value: "hours_gte", label: "Volunteer hours ≥" },
  { value: "events_gte", label: "Events attended ≥" },
  { value: "gifts_gte", label: "Gift count ≥" },
  { value: "giving_cents_gte", label: "Total given (¢) ≥" },
  { value: "member", label: "Active member" },
];
const TIERS = ["bronze", "silver", "gold", "special"];
const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

type Draft = Partial<BadgeDef> & { criteriaType?: string; criteriaValue?: number };

export function Badges() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["badges"], queryFn: api.badges.list });
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>({});
  const [slugTouched, setSlugTouched] = useState(false);

  const save = useMutation({
    mutationFn: (draft: Draft) => {
      const criteria: Record<string, unknown> = { type: draft.criteriaType ?? "manual" };
      if (draft.criteriaValue != null && draft.criteriaType && draft.criteriaType.endsWith("gte")) criteria.value = Number(draft.criteriaValue);
      return api.badges.upsert({
        slug: draft.slug, name: draft.name, description: draft.description, icon: draft.icon || "award",
        category: draft.category || "milestone", tier: draft.tier || "bronze", points: Number(draft.points ?? 10),
        public_default: draft.public_default ?? true, is_active: draft.is_active ?? true, sort: Number(draft.sort ?? 0),
        criteria,
      });
    },
    onSuccess: () => { setOpen(false); qc.invalidateQueries({ queryKey: ["badges"] }); toast.success("Saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.badges.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["badges"] }); toast.success("Deleted"); },
  });
  const recompute = useMutation({
    mutationFn: () => api.badges.recompute(),
    onSuccess: (r) => toast.success(`Recomputed — ${r.awarded} badge(s) awarded`),
  });

  function openNew() { setD({ tier: "bronze", points: 10, criteriaType: "manual", public_default: true, is_active: true }); setSlugTouched(false); setOpen(true); }
  function openEdit(b: BadgeDef) {
    const ct = (b.criteria?.type as string) ?? "manual";
    setD({ ...b, criteriaType: ct, criteriaValue: b.criteria?.value as number });
    setSlugTouched(true); setOpen(true);
  }

  const cols = useMemo<ColumnDef<BadgeDef, unknown>[]>(() => [
    { accessorKey: "name", header: "Badge", cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.name}</div>
        <div className="text-xs text-muted-foreground">{row.original.description}</div>
      </div>
    ) },
    { accessorKey: "category", header: "Category", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.category}</span> },
    { accessorKey: "tier", header: "Tier", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.tier}</Badge> },
    { accessorKey: "points", header: "Points" },
    { id: "criteria", header: "Awarded", cell: ({ row }) => {
      const c = row.original.criteria || {};
      return <span className="text-xs text-muted-foreground">{c.type === "manual" ? "Manual" : `${c.type}${c.value != null ? ` ${c.value}` : ""}`}</span>;
    } },
    { id: "actions", header: "", cell: ({ row }) => (
      <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${row.original.name}"?`)) remove.mutate(row.original.id); }}>
        <Trash2 className="h-4 w-4 text-muted-foreground" />
      </Button>
    ) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const needsValue = d.criteriaType && d.criteriaType.endsWith("gte");

  return (
    <Layout>
      <PageHeader title="Badges" description="Gamification catalog — auto-awarded by activity or granted manually"
        actions={<div className="flex gap-2">
          <Button variant="outline" onClick={() => recompute.mutate()} disabled={recompute.isPending}><RefreshCw className="h-4 w-4" /> Recompute</Button>
          <Button onClick={openNew}><Plus className="h-4 w-4" /> New badge</Button>
        </div>} />

      <DataTable columns={cols} data={list.data ?? []} onRowClick={(r) => openEdit(r)} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{d.id ? "Edit badge" : "New badge"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-2">
              <Label>Name</Label>
              <Input value={d.name ?? ""} onChange={(e) => { const name = e.target.value; setD((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(name) })); }} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2"><Label>Slug</Label><Input value={d.slug ?? ""} onChange={(e) => { setSlugTouched(true); setD((x) => ({ ...x, slug: e.target.value })); }} /></div>
              <div className="grid gap-2"><Label>Icon (lucide)</Label><Input value={d.icon ?? ""} onChange={(e) => setD((x) => ({ ...x, icon: e.target.value }))} placeholder="award" /></div>
            </div>
            <div className="grid gap-2"><Label>Description</Label><Input value={d.description ?? ""} onChange={(e) => setD((x) => ({ ...x, description: e.target.value }))} /></div>
            <div className="grid grid-cols-3 gap-4">
              <div className="grid gap-2"><Label>Category</Label><Input value={d.category ?? ""} onChange={(e) => setD((x) => ({ ...x, category: e.target.value }))} placeholder="milestone" /></div>
              <div className="grid gap-2">
                <Label>Tier</Label>
                <Select value={d.tier} onValueChange={(v) => setD((x) => ({ ...x, tier: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{TIERS.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-2"><Label>Points</Label><Input type="number" value={d.points ?? 10} onChange={(e) => setD((x) => ({ ...x, points: Number(e.target.value) }))} /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Awarded when</Label>
                <Select value={d.criteriaType} onValueChange={(v) => setD((x) => ({ ...x, criteriaType: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CRITERIA_TYPES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {needsValue && (
                <div className="grid gap-2"><Label>Threshold</Label><Input type="number" value={d.criteriaValue ?? 0} onChange={(e) => setD((x) => ({ ...x, criteriaValue: Number(e.target.value) }))} /></div>
              )}
            </div>
            <div className="flex gap-6 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={d.public_default ?? true} onChange={(e) => setD((x) => ({ ...x, public_default: e.target.checked }))} /> Show on public profiles</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={d.is_active ?? true} onChange={(e) => setD((x) => ({ ...x, is_active: e.target.checked }))} /> Active</label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!d.name || !d.slug || save.isPending} onClick={() => save.mutate(d)}><Award className="h-4 w-4" /> {d.id ? "Save" : "Create"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
