import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted" | "destructive"> = {
  completed: "success", pending: "warning", failed: "destructive",
  refunded: "muted", partially_refunded: "warning", cancelled: "muted",
};

export function GiftDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const order = useQuery({ queryKey: ["order", id], queryFn: () => api.fundraising.getOrder(id) });
  const o = order.data;

  const refund = useMutation({
    mutationFn: (p: { paymentId: string; cents: number }) => api.fundraising.refundPayment(p.paymentId, p.cents, "admin refund"),
    onSuccess: () => { toast.success("Refund recorded"); qc.invalidateQueries({ queryKey: ["order", id] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Refund failed"),
  });

  return (
    <DetailShell
      backTo="/fundraising"
      backLabel="Fundraising"
      loading={order.isLoading}
      title={o ? money(o.total_cents, o.currency) : "Gift"}
      badge={o ? { label: o.status.replace("_", " "), variant: statusVariant[o.status] ?? "secondary" } : undefined}
      subtitle={
        o && (
          <span>
            {new Date(o.created_at).toLocaleString()} {o.source ? `· via ${o.source}` : ""}
            {o.contact_id && <> · <Link to={`/contacts/${o.contact_id}`} className="text-primary hover:underline">view contact</Link></>}
          </span>
        )
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Line items</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow><TableHead>Kind</TableHead><TableHead>Label</TableHead><TableHead className="text-right">Amount</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {(o?.items ?? []).map((it, i) => (
                  <TableRow key={i}>
                    <TableCell className="capitalize">{it.kind.replace("_", " ")}</TableCell>
                    <TableCell className="text-muted-foreground">{(it as { label?: string }).label ?? "—"}</TableCell>
                    <TableCell className="text-right font-medium">{money(it.amount_cents)}</TableCell>
                  </TableRow>
                ))}
                {(o?.items?.length ?? 0) === 0 && <TableRow><TableCell colSpan={3} className="text-muted-foreground">No line items.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Method</TableHead><TableHead>Status</TableHead>
                  <TableHead className="text-right">Amount</TableHead><TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(o?.payments ?? []).map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="capitalize">{p.method}</TableCell>
                    <TableCell><Badge variant={statusVariant[p.status] ?? "secondary"}>{p.status}</Badge></TableCell>
                    <TableCell className="text-right font-medium">{money(p.amount_cents)}</TableCell>
                    <TableCell className="text-right">
                      {p.status === "completed" && (
                        <Button size="sm" variant="outline" disabled={refund.isPending}
                          onClick={() => refund.mutate({ paymentId: p.id, cents: p.amount_cents })}>
                          Refund
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {(o?.payments?.length ?? 0) === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No payments.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}
