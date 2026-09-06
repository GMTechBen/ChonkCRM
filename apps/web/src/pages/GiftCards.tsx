import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Gift, Plus, CreditCard, Wallet, Ticket } from "lucide-react";
import { api, money, type GiftCard } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { DataTable } from "@/components/DataTable";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/components/ui/sonner";

const SCOPES = [
  { value: "any", label: "Anything" },
  { value: "store", label: "Store only" },
  { value: "donations", label: "Donations only" },
  { value: "events", label: "Events only" },
  { value: "memberships", label: "Memberships only" },
];
const scopeLabel = (s: string) => SCOPES.find((x) => x.value === s)?.label ?? s;
const statusVariant: Record<string, "success" | "muted" | "warning"> = { active: "success", void: "muted", expired: "warning" };
const cents = (s: string) => Math.round(parseFloat(s || "0") * 100);

export function GiftCards() {
  const qc = useQueryClient();
  const cards = useQuery({ queryKey: ["gift-cards"], queryFn: api.giftCards.list });
  const [selected, setSelected] = useState<string | null>(null);
  const rows = cards.data ?? [];
  const stats = useMemo(() => ({
    total: rows.length,
    active: rows.filter((c) => c.status === "active").length,
    outstanding: rows.reduce((s, c) => s + (c.status === "active" ? c.balance_cents : 0), 0),
    issued: rows.reduce((s, c) => s + c.initial_cents, 0),
  }), [rows]);

  const cols = useMemo<ColumnDef<GiftCard, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    { id: "recipient", header: "Recipient", accessorFn: (c) => c.recipient_name ?? c.recipient_email ?? "", cell: ({ getValue }) => <span className="text-muted-foreground">{(getValue() as string) || "—"}</span> },
    { accessorKey: "scope", header: "Applies to", cell: ({ row }) => <Badge variant="secondary">{scopeLabel(row.original.scope)}</Badge> },
    { id: "balance", header: "Balance", cell: ({ row }) => <span className="tabular-nums"><span className="font-medium">{money(row.original.balance_cents)}</span> <span className="text-muted-foreground">/ {money(row.original.initial_cents)}</span></span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] ?? "muted"} dot className="capitalize">{row.original.status}</Badge> },
    { accessorKey: "issued_at", header: "Issued", cell: ({ row }) => <span className="text-muted-foreground">{new Date(row.original.issued_at).toLocaleDateString()}</span> },
  ], []);

  return (
    <Layout>
      <PageHeader title="Gift Cards" description="Stored-value cards — issue, sell, redeem & track"
        actions={<IssueDialog onDone={() => qc.invalidateQueries({ queryKey: ["gift-cards"] })} />} />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Cards issued" value={String(stats.total)} icon={Gift} />
        <KpiTile label="Active" value={String(stats.active)} icon={Ticket} accent="text-primary" />
        <KpiTile label="Outstanding balance" value={money(stats.outstanding)} sub="unredeemed on active cards" icon={Wallet} accent="text-emerald-600" />
        <KpiTile label="Total value issued" value={money(stats.issued)} icon={CreditCard} accent="text-blue-600" />
      </div>

      <div className="mb-6"><RedeemPanel onDone={() => qc.invalidateQueries({ queryKey: ["gift-cards"] })} /></div>

      <DataTable columns={cols} tableKey="gift-cards" data={rows} loading={cards.isLoading}
        onRowClick={(c) => setSelected(c.id)} searchPlaceholder="Search by code or recipient…" emptyMessage="No gift cards yet." />

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full sm:max-w-md">
          {selected && <CardDetail id={selected} onChanged={() => qc.invalidateQueries({ queryKey: ["gift-cards"] })} />}
        </SheetContent>
      </Sheet>
    </Layout>
  );
}

function IssueDialog({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [scope, setScope] = useState("any");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [expires, setExpires] = useState("");
  const [charge, setCharge] = useState(true);
  const body = () => ({
    amount_cents: cents(amount), scope,
    recipient_name: name || undefined, recipient_email: email || undefined,
    message: message || undefined, expires_at: expires ? new Date(expires).toISOString() : undefined,
  });
  const m = useMutation({
    mutationFn: () => (charge ? api.giftCards.purchase(body()) : api.giftCards.issue(body())),
    onSuccess: (c) => { setOpen(false); setAmount(""); setName(""); setEmail(""); setMessage(""); setExpires(""); onDone(); toast.success(`Gift card ${c.code} — ${charge ? "sold" : "issued"}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New gift card</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Issue a gift card</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Amount ($)</Label><Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50.00" autoFocus /></div>
            <div className="space-y-1.5"><Label>Applies to</Label>
              <Select value={scope} onValueChange={setScope}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{SCOPES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Recipient name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Recipient email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label>Message (optional)</Label><Textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Happy trails!" /></div>
          <div className="space-y-1.5"><Label>Expires (optional)</Label><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={charge} onChange={(e) => setCharge(e.target.checked)} /> Charge a card for this purchase (uncheck to comp)</label>
        </div>
        <DialogFooter><Button disabled={!amount || m.isPending} onClick={() => m.mutate()}>{m.isPending ? "…" : charge ? "Sell card" : "Issue (comp)"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RedeemPanel({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [scope, setScope] = useState("");
  const balance = useQuery({ queryKey: ["gc-balance", code], queryFn: () => api.giftCards.balance(code), enabled: code.length > 4, retry: false });
  const redeem = useMutation({
    mutationFn: () => api.giftCards.redeem({ code, amount_cents: cents(amount), scope: scope || undefined }),
    onSuccess: (r) => { setAmount(""); onDone(); balance.refetch(); toast.success(`Applied ${money(r.applied_cents)} · ${money(r.remaining_cents)} left`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Redeem / check a card</CardTitle><CardDescription>Look up a balance and apply it to a purchase.</CardDescription></CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className="text-xs">Code</Label><Input className="h-8 w-52 font-mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CHONK-XXXX-XXXX-XXXX" /></div>
          <div className="space-y-1"><Label className="text-xs">Amount ($)</Label><Input className="h-8 w-24" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" /></div>
          <div className="space-y-1"><Label className="text-xs">For</Label>
            <Select value={scope || "any"} onValueChange={(v) => setScope(v === "any" ? "" : v)}><SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
              <SelectContent>{SCOPES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent></Select></div>
          <Button size="sm" disabled={!code || !amount || redeem.isPending} onClick={() => redeem.mutate()}>Apply</Button>
          {balance.data && <span className="text-sm text-muted-foreground">Balance: <span className="font-medium text-foreground">{money(balance.data.balance_cents)}</span> · {balance.data.status}</span>}
          {balance.isError && code.length > 4 && <span className="text-sm text-destructive">No card found.</span>}
        </div>
      </CardContent>
    </Card>
  );
}

function CardDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["gift-card", id], queryFn: () => api.giftCards.get(id) });
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const refresh = () => { q.refetch(); onChanged(); };
  const adjust = useMutation({ mutationFn: () => api.giftCards.adjust(id, cents(delta), note || "Manual adjustment"), onSuccess: () => { setDelta(""); setNote(""); refresh(); toast.success("Adjusted"); } });
  const voidCard = useMutation({ mutationFn: () => api.giftCards.void(id), onSuccess: () => { refresh(); toast.success("Card voided"); } });
  const c = q.data?.card;
  return (
    <>
      <SheetHeader><SheetTitle className="font-mono text-base">{c?.code ?? "Gift card"}</SheetTitle></SheetHeader>
      {c && (
        <div className="mt-4 space-y-4">
          <div className="rounded-lg border p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold tabular-nums">{money(c.balance_cents)}</span>
              <Badge variant={statusVariant[c.status] ?? "muted"} dot className="capitalize">{c.status}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">of {money(c.initial_cents)} · applies to {scopeLabel(c.scope).toLowerCase()}{c.expires_at ? ` · expires ${new Date(c.expires_at).toLocaleDateString()}` : ""}</p>
            {(c.recipient_name || c.recipient_email) && <p className="mt-1 text-xs text-muted-foreground">To: {c.recipient_name}{c.recipient_email ? ` · ${c.recipient_email}` : ""}</p>}
          </div>

          {c.status === "active" && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-medium">Adjust balance</p>
              <div className="flex gap-2">
                <Input className="h-8 w-24" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="±$" />
                <Input className="h-8 flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason" />
                <Button size="sm" disabled={!delta || adjust.isPending} onClick={() => adjust.mutate()}>Apply</Button>
              </div>
              <Button size="sm" variant="ghost" className="text-destructive" disabled={voidCard.isPending} onClick={() => { if (confirm("Void this card? Its balance becomes unusable.")) voidCard.mutate(); }}>Void card</Button>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Ledger</p>
            <ul className="divide-y text-sm">
              {(q.data?.history ?? []).map((t) => (
                <li key={t.id} className="flex items-center justify-between py-1.5">
                  <span className="capitalize">{t.kind}{t.note ? ` · ${t.note}` : ""}</span>
                  <span className="flex items-center gap-3 tabular-nums">
                    <span className={t.amount_cents < 0 ? "text-rose-600" : "text-emerald-600"}>{t.amount_cents < 0 ? "" : "+"}{money(t.amount_cents)}</span>
                    <span className="text-muted-foreground">{money(t.balance_after_cents)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
