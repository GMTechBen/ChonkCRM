import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { api, money, type Pledge } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const instVariant: Record<string, "success" | "warning" | "muted"> = { paid: "success", pending: "warning", skipped: "muted" };
const PLEDGE_STATUSES = ["planned", "active", "completed", "cancelled"];

export function PledgeDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pledge", id], queryFn: () => api.pledges.get(id) });
  const p = q.data;
  const [editOpen, setEditOpen] = useState(false);
  const pay = useMutation({
    mutationFn: (iid: string) => api.pledges.pay(id, iid),
    onSuccess: () => { toast.success("Payment recorded"); qc.invalidateQueries({ queryKey: ["pledge", id] }); qc.invalidateQueries({ queryKey: ["pledges"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const pct = p && p.amount_cents > 0 ? Math.round((p.paid_cents / p.amount_cents) * 100) : 0;

  return (
    <DetailShell backTo="/pledges" backLabel="Pledges" loading={q.isLoading}
      title={p ? `${money(p.amount_cents)} pledge` : "Pledge"}
      badge={p ? { label: p.status, variant: p.status === "completed" ? "success" : p.status === "cancelled" ? "muted" : "warning" } : undefined}
      subtitle={p && <Link to={`/contacts/${p.contact_id}`} className="text-primary hover:underline">{p.contact_name}</Link>}
      actions={p && <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>}
    >
      {p && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="h-fit">
            <CardHeader className="pb-3"><CardTitle className="text-sm">Progress</CardTitle></CardHeader>
            <CardContent>
              <div className="text-3xl font-semibold">{money(p.paid_cents)}</div>
              <p className="text-sm text-muted-foreground">of {money(p.amount_cents)} pledged</p>
              <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
              <p className="mt-1 text-xs text-muted-foreground">{pct}% collected · {p.installments}× {p.frequency}</p>
              {p.notes && <p className="mt-3 border-t pt-3 text-sm text-muted-foreground">{p.notes}</p>}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="pb-3"><CardTitle className="text-sm">Installment schedule</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader><TableRow><TableHead>#</TableHead><TableHead>Due</TableHead><TableHead>Amount</TableHead><TableHead>Status</TableHead><TableHead></TableHead></TableRow></TableHeader>
                <TableBody>
                  {(p.schedule ?? []).map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="text-muted-foreground">{it.seq}</TableCell>
                      <TableCell>{new Date(it.due_date).toLocaleDateString()}</TableCell>
                      <TableCell className="font-medium">{money(it.amount_cents)}</TableCell>
                      <TableCell><Badge variant={instVariant[it.status] ?? "muted"} dot className="capitalize">{it.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {it.status === "pending" && <Button size="sm" variant="outline" disabled={pay.isPending} onClick={() => pay.mutate(it.id)}>Record payment</Button>}
                        {it.order_id && <Link to={`/orders/${it.order_id}`} className="text-xs text-primary hover:underline">gift →</Link>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {p && editOpen && <PledgeEditDialog pledge={p} onClose={() => setEditOpen(false)} />}
    </DetailShell>
  );
}

function PledgeEditDialog({ pledge, onClose }: { pledge: Pledge; onClose: () => void }) {
  const qc = useQueryClient();
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const [status, setStatus] = useState(pledge.status);
  const [notes, setNotes] = useState(pledge.notes ?? "");
  const [fundId, setFundId] = useState(pledge.fund_id ?? "");
  const save = useMutation({
    mutationFn: () => api.pledges.update(pledge.id, { status, notes, fund_id: fundId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pledge", pledge.id] });
      qc.invalidateQueries({ queryKey: ["pledges"] });
      onClose();
      toast.success("Pledge updated");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit pledge</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Status</Label>
            <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PLEDGE_STATUSES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label>Fund</Label>
            <Select value={fundId} onValueChange={setFundId}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>{(funds.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label>Notes</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Internal notes" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
