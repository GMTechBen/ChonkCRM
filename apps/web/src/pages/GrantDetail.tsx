import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money, type Grant, type GrantInput } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const STAGES = ["prospect", "applied", "awarded", "reporting", "declined", "closed"];
const statusVariant: Record<string, "success" | "warning" | "muted" | "destructive" | "default"> = {
  awarded: "success", reporting: "default", closed: "muted", applied: "warning", prospect: "warning", declined: "destructive",
};

function dstr(s?: string) { return s ? s.slice(0, 10) : ""; }

export function GrantDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["grant", id], queryFn: () => api.grants.get(id) });
  const del = useMutation({
    mutationFn: () => api.grants.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["grants"] }); toast.success("Grant deleted"); navigate("/grants"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const [f, setF] = useState<Grant | null>(null);
  useEffect(() => { if (q.data) setF(q.data); }, [q.data]);

  const save = useMutation({
    mutationFn: () => {
      const b: GrantInput = f ? {
        name: f.name, grantor: f.grantor, program: f.program, status: f.status,
        amount_requested_cents: f.amount_requested_cents, amount_awarded_cents: f.amount_awarded_cents,
        fund_id: f.fund_id, submitted_date: dstr(f.submitted_date), decision_date: dstr(f.decision_date),
        report_due_date: dstr(f.report_due_date), notes: f.notes,
      } : {};
      return api.grants.update(id, b);
    },
    onSuccess: () => { toast.success("Grant saved"); qc.invalidateQueries({ queryKey: ["grant", id] }); qc.invalidateQueries({ queryKey: ["grants"] }); qc.invalidateQueries({ queryKey: ["grant-stats"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const set = (patch: Partial<Grant>) => setF((p) => (p ? { ...p, ...patch } : p));
  const dollars = (c: number) => (c / 100).toString();

  return (
    <DetailShell backTo="/grants" backLabel="Grants" loading={q.isLoading}
      title={f?.name ?? "Grant"} badge={f ? { label: f.status, variant: statusVariant[f.status] ?? "muted" } : undefined}
      subtitle={f?.grantor}
      actions={<div className="flex gap-2">
        <Button variant="outline" className="text-destructive" onClick={() => { if (confirm(`Delete grant "${f?.name}"?`)) del.mutate(); }} disabled={del.isPending}><Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete</Button>
        <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
      </div>}
    >
      {f && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3"><CardTitle className="text-sm">Details</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Grant name</Label><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Grantor</Label><Input value={f.grantor} onChange={(e) => set({ grantor: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Program</Label><Input value={f.program} onChange={(e) => set({ program: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Stage</Label>
                <Select value={f.status} onValueChange={(v) => set({ status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{STAGES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-1.5"><Label>Designation fund</Label>
                <Select value={f.fund_id ?? ""} onValueChange={(v) => set({ fund_id: v })}>
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>{(funds.data ?? []).map((fd) => <SelectItem key={fd.id} value={fd.id}>{fd.name}</SelectItem>)}</SelectContent>
                </Select></div>
              <div />
              <div className="space-y-1.5"><Label>Requested ($)</Label><Input type="number" value={dollars(f.amount_requested_cents)} onChange={(e) => set({ amount_requested_cents: Math.round(parseFloat(e.target.value || "0") * 100) })} /></div>
              <div className="space-y-1.5"><Label>Awarded ($)</Label><Input type="number" value={dollars(f.amount_awarded_cents)} onChange={(e) => set({ amount_awarded_cents: Math.round(parseFloat(e.target.value || "0") * 100) })} /></div>
              <div className="space-y-1.5"><Label>Submitted</Label><Input type="date" value={dstr(f.submitted_date)} onChange={(e) => set({ submitted_date: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Decision</Label><Input type="date" value={dstr(f.decision_date)} onChange={(e) => set({ decision_date: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Report due</Label><Input type="date" value={dstr(f.report_due_date)} onChange={(e) => set({ report_due_date: e.target.value })} /></div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Notes</Label><Textarea rows={4} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader className="pb-3"><CardTitle className="text-sm">Award</CardTitle></CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold">{money(f.amount_awarded_cents || f.amount_requested_cents)}</p>
              <p className="text-sm text-muted-foreground">{f.amount_awarded_cents > 0 ? "awarded" : "requested"}</p>
              {f.amount_awarded_cents > 0 && f.amount_requested_cents > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">{Math.round((f.amount_awarded_cents / f.amount_requested_cents) * 100)}% of ask</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </DetailShell>
  );
}
