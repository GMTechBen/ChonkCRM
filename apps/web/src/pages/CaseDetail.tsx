import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type CaseRecord } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "warning" | "success" | "muted"> = { open: "warning", resolved: "success", closed: "muted" };

export function CaseDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["case", id], queryFn: () => api.cases.get(id) });
  const types = useQuery({ queryKey: ["case-types"], queryFn: api.cases.types });
  const users = useQuery({ queryKey: ["admin-users"], queryFn: api.admin.users });
  const [f, setF] = useState<CaseRecord | null>(null);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);

  const save = useMutation({
    mutationFn: () => api.cases.update(id, f ? { subject: f.subject, status: f.status, priority: f.priority, case_type_id: f.case_type_id, assignee_id: f.assignee_id ?? "", details: f.details } : {}),
    onSuccess: () => { toast.success("Case saved"); qc.invalidateQueries({ queryKey: ["case", id] }); qc.invalidateQueries({ queryKey: ["cases"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const set = (patch: Partial<CaseRecord>) => setF((p) => (p ? { ...p, ...patch } : p));

  return (
    <DetailShell backTo="/cases" backLabel="Cases" loading={q.isLoading}
      title={f?.subject ?? "Case"} badge={f ? { label: f.status, variant: statusVariant[f.status] ?? "muted" } : undefined}
      subtitle={f && <Link to={`/contacts/${f.contact_id}`} className="text-primary hover:underline">{f.contact_name}</Link>}
      actions={<Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>}
    >
      {f && (
        <Card className="max-w-2xl">
          <CardHeader className="pb-3"><CardTitle className="text-sm">Case details</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2"><Label>Subject</Label><input className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Status</Label>
              <Select value={f.status} onValueChange={(v) => set({ status: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["open", "resolved", "closed"].map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Priority</Label>
              <Select value={f.priority} onValueChange={(v) => set({ priority: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["low", "normal", "high"].map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Type</Label>
              <Select value={f.case_type_id ?? ""} onValueChange={(v) => set({ case_type_id: v })}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{(types.data ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Assignee</Label>
              <Select value={f.assignee_id ?? ""} onValueChange={(v) => set({ assignee_id: v })}><SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
                <SelectContent>{(users.data ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name || u.email}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Opened</Label><p className="pt-2 text-sm text-muted-foreground">{new Date(f.opened_date).toLocaleDateString()}{f.closed_date ? ` · closed ${new Date(f.closed_date).toLocaleDateString()}` : ""}</p></div>
            <div className="space-y-1.5 sm:col-span-2"><Label>Details</Label><Textarea rows={5} value={f.details} onChange={(e) => set({ details: e.target.value })} /></div>
          </CardContent>
        </Card>
      )}
    </DetailShell>
  );
}
