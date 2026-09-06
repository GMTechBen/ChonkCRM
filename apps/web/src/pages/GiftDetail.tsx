import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api, money, type Order } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ContactPicker } from "@/components/ContactPicker";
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
                    <TableCell><Badge variant={statusVariant[p.status] ?? "secondary"} dot className="capitalize">{p.status}</Badge></TableCell>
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

        {o && <ReceiptCard orderId={o.id} />}
        {o && <SoftCreditsCard order={o} />}
        {o && <MatchingGiftsCard order={o} />}
        {o && (o.items ?? []).some((it) => it.kind === "product") && <FulfillmentCard orderId={o.id} />}
      </div>
    </DetailShell>
  );
}

function SoftCreditsCard({ order }: { order: Order }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);
  const [amount, setAmount] = useState((order.total_cents / 100).toString());
  const [type, setType] = useState("solicited");
  const inv = () => qc.invalidateQueries({ queryKey: ["order", order.id] });
  const add = useMutation({
    mutationFn: () => api.fundraising.addSoftCredit(order.id, { contact_id: contact!.id, amount_cents: Math.round(parseFloat(amount || "0") * 100), type }),
    onSuccess: () => { setOpen(false); setContact(null); inv(); toast.success("Soft credit added"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.fundraising.deleteSoftCredit(id),
    onSuccess: () => { inv(); toast.success("Removed"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Soft credits</CardTitle>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Add</Button></CardHeader>
      <CardContent>
        {(order.soft_credits?.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">None. Soft-credit a solicitor or household partner without double-counting revenue.</p> : (
          <ul className="space-y-2 text-sm">
            {order.soft_credits!.map((sc) => (
              <li key={sc.id} className="group flex items-center gap-2">
                <Link to={`/contacts/${sc.contact_id}`} className="flex-1 text-primary hover:underline">{sc.contact_name}</Link>
                <span className="text-muted-foreground capitalize">{sc.type}</span>
                <span className="font-medium tabular-nums">{money(sc.amount_cents)}</span>
                <button onClick={() => remove.mutate(sc.id)} className="opacity-0 group-hover:opacity-100"><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add soft credit</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Contact</Label><ContactPicker value={contact} onChange={setContact} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Amount ($)</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Type</Label>
                <Select value={type} onValueChange={setType}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="solicited">Solicited</SelectItem><SelectItem value="household">Household</SelectItem><SelectItem value="honor">In honor of</SelectItem></SelectContent></Select></div>
            </div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!contact || add.isPending} onClick={() => add.mutate()}>Add</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ReceiptCard({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ["order-receipt", orderId], queryFn: () => api.fundraising.orderReceipt(orderId) });
  const resend = useMutation({
    mutationFn: (id: string) => api.fundraising.resendReceipt(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["order-receipt", orderId] }); toast.success("Receipt sent"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const rc = r.data;
  return (
    <Card>
      <CardHeader><CardTitle>Tax receipt</CardTitle></CardHeader>
      <CardContent>
        {!rc ? <p className="text-sm text-muted-foreground">No receipt for this gift.</p> : (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Deductible</span><span className="font-medium tabular-nums">{money(rc.deductible_cents, rc.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Issued</span><span>{rc.issued_at ? new Date(rc.issued_at).toLocaleDateString() : "—"}</span></div>
            <Button size="sm" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate(rc.id)}>{resend.isPending ? "Sending…" : "Resend receipt"}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const fulfillVariant: Record<string, "success" | "warning" | "muted" | "info"> = { delivered: "success", shipped: "info", pending: "warning", cancelled: "muted" };

function FulfillmentCard({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const f = useQuery({ queryKey: ["fulfillment", orderId], queryFn: () => api.commerce.fulfillment(orderId) });
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [shipOpen, setShipOpen] = useState(false);
  const inv = () => qc.invalidateQueries({ queryKey: ["fulfillment", orderId] });
  const setStatus = useMutation({
    mutationFn: (status: string) => api.commerce.setFulfillmentStatus(orderId, status),
    onSuccess: () => { inv(); toast.success("Updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const ship = useMutation({
    mutationFn: () => api.commerce.addShipment(orderId, { carrier, tracking }),
    onSuccess: () => { setShipOpen(false); setCarrier(""); setTracking(""); inv(); toast.success("Shipment recorded"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const status = f.data?.status ?? "pending";
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Fulfillment</CardTitle>
        <Badge variant={fulfillVariant[status] ?? "warning"} dot className="capitalize">{status}</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setShipOpen(true)}>Add shipment</Button>
          {status !== "delivered" && <Button size="sm" variant="outline" onClick={() => setStatus.mutate("delivered")}>Mark delivered</Button>}
          {status !== "cancelled" && <Button size="sm" variant="ghost" onClick={() => setStatus.mutate("cancelled")}>Cancel</Button>}
        </div>
        {(f.data?.shipments?.length ?? 0) > 0 ? (
          <ul className="space-y-1.5 text-sm">
            {f.data!.shipments.map((sh) => (
              <li key={sh.id} className="flex items-center gap-2">
                <span className="font-medium">{sh.carrier || "Shipment"}</span>
                {sh.tracking && <span className="font-mono text-xs text-muted-foreground">{sh.tracking}</span>}
                <span className="ml-auto text-xs text-muted-foreground">{sh.shipped_at ? new Date(sh.shipped_at).toLocaleDateString() : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No shipments recorded.</p>}
      </CardContent>
      <Dialog open={shipOpen} onOpenChange={setShipOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add shipment</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Carrier</Label><Input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="USPS, UPS…" /></div>
            <div className="space-y-1.5"><Label>Tracking number</Label><Input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="1Z…" /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setShipOpen(false)}>Cancel</Button><Button disabled={ship.isPending} onClick={() => ship.mutate()}>Record & mark shipped</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

const mgVariant: Record<string, "success" | "warning" | "muted" | "info"> = { received: "success", pending: "warning", requested: "info", declined: "muted" };

function MatchingGiftsCard({ order }: { order: Order }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [employer, setEmployer] = useState<{ id: string; name: string } | null>(null);
  const [amount, setAmount] = useState((order.total_cents / 100).toString());
  const inv = () => qc.invalidateQueries({ queryKey: ["order", order.id] });
  const add = useMutation({
    mutationFn: () => api.fundraising.addMatchingGift(order.id, { employer_contact_id: employer?.id, amount_cents: Math.round(parseFloat(amount || "0") * 100) }),
    onSuccess: () => { setOpen(false); setEmployer(null); inv(); toast.success("Matching gift recorded"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: string }) => api.fundraising.updateMatchingGift(v.id, { status: v.status }),
    onSuccess: () => { inv(); toast.success("Updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.fundraising.deleteMatchingGift(id),
    onSuccess: () => { inv(); toast.success("Removed"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Matching gifts</CardTitle>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Add</Button></CardHeader>
      <CardContent>
        {(order.matching_gifts?.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">None. Track an employer match through request → received.</p> : (
          <ul className="space-y-2 text-sm">
            {order.matching_gifts!.map((mg) => (
              <li key={mg.id} className="group flex items-center gap-2">
                <span className="flex-1">{mg.employer_name || "Employer"}</span>
                <span className="font-medium tabular-nums">{money(mg.amount_cents)}</span>
                <Select value={mg.status} onValueChange={(s) => setStatus.mutate({ id: mg.id, status: s })}>
                  <SelectTrigger className="h-7 w-32"><SelectValue><Badge variant={mgVariant[mg.status] ?? "muted"} dot className="capitalize">{mg.status}</Badge></SelectValue></SelectTrigger>
                  <SelectContent><SelectItem value="pending">Pending</SelectItem><SelectItem value="requested">Requested</SelectItem><SelectItem value="received">Received</SelectItem><SelectItem value="declined">Declined</SelectItem></SelectContent>
                </Select>
                <button onClick={() => remove.mutate(mg.id)} className="opacity-0 group-hover:opacity-100"><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record matching gift</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Employer (org contact, optional)</Label><ContactPicker value={employer} onChange={setEmployer} /></div>
            <div className="space-y-1.5"><Label>Match amount ($)</Label><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={add.isPending} onClick={() => add.mutate()}>Record</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
