import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

const instVariant: Record<string, "success" | "warning" | "muted"> = { paid: "success", pending: "warning", skipped: "muted" };

export function PledgeDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pledge", id], queryFn: () => api.pledges.get(id) });
  const p = q.data;
  const pay = useMutation({
    mutationFn: (iid: string) => api.pledges.pay(id, iid),
    onSuccess: () => { toast.success("Payment recorded"); qc.invalidateQueries({ queryKey: ["pledge", id] }); qc.invalidateQueries({ queryKey: ["pledges"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const pct = p && p.amount_cents > 0 ? Math.round((p.paid_cents / p.amount_cents) * 100) : 0;

  return (
    <DetailShell backTo="/pledges" backLabel="Pledges" loading={q.isLoading}
      title={p ? `${money(p.amount_cents)} pledge` : "Pledge"}
      badge={p ? { label: p.status, variant: p.status === "completed" ? "success" : "warning" } : undefined}
      subtitle={p && <Link to={`/contacts/${p.contact_id}`} className="text-primary hover:underline">{p.contact_name}</Link>}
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
                      <TableCell><Badge variant={instVariant[it.status] ?? "muted"}>{it.status}</Badge></TableCell>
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
    </DetailShell>
  );
}
