import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus, Radio, Trash2 } from "lucide-react";
import { api, money, type LiveMoment } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function LiveFundraising() {
  const [selected, setSelected] = useState<string | null>(null);
  const moments = useQuery({ queryKey: ["moments"], queryFn: api.live.moments });

  if (selected) return <Console momentId={selected} onBack={() => setSelected(null)} />;

  return (
    <Layout>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Live Events</h1>
          <p className="text-sm text-muted-foreground">Gala / raise-the-paddle displays with a live thermometer, fund-a-need levels, and leaderboard.</p>
        </div>
        <NewMomentDialog />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(moments.data ?? []).map((m) => (
          <Card key={m.id} className="cursor-pointer transition-colors hover:border-primary/50" onClick={() => setSelected(m.id)}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{m.name}</span>
                <Badge variant={m.status === "live" ? "default" : "secondary"} className="capitalize">{m.status}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">/{m.slug}</p>
              {m.match_multiplier > 1 && <p className="mt-2 text-xs text-amber-600">{m.match_multiplier}× match · {money(m.match_pool_cents)} pool</p>}
            </CardContent>
          </Card>
        ))}
        {moments.data?.length === 0 && <p className="text-sm text-muted-foreground">No live events yet. Create one to get started.</p>}
      </div>
    </Layout>
  );
}

function NewMomentDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [pool, setPool] = useState("");
  const [mult, setMult] = useState("1");
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns, enabled: open });

  const create = useMutation({
    mutationFn: () => api.live.createMoment({
      name, slug: slug || slugify(name), campaign_id: campaignId,
      match_pool_cents: Math.round(parseFloat(pool || "0") * 100), match_multiplier: parseFloat(mult || "1"),
    }),
    onSuccess: () => { toast.success("Live event created"); qc.invalidateQueries({ queryKey: ["moments"] }); setOpen(false); setName(""); setSlug(""); setCampaignId(""); setPool(""); setMult("1"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New live event</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Create a live event</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Name</Label><Input value={name} onChange={(e) => { setName(e.target.value); setSlug(slugify(e.target.value)); }} placeholder="Spring Gala 2026" /></div>
          <div><Label>Display URL slug</Label><Input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} placeholder="spring-gala-2026" /></div>
          <div>
            <Label>Campaign (goal + total)</Label>
            <Select value={campaignId} onValueChange={setCampaignId}>
              <SelectTrigger><SelectValue placeholder="Choose a campaign…" /></SelectTrigger>
              <SelectContent>{(campaigns.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name} · {money(c.goal_cents)} goal</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Match pool ($)</Label><Input type="number" min="0" value={pool} onChange={(e) => setPool(e.target.value)} placeholder="0" /></div>
            <div><Label>Match multiplier</Label><Input type="number" min="1" step="1" value={mult} onChange={(e) => setMult(e.target.value)} /></div>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={!name || !campaignId || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Creating…" : "Create"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Console({ momentId, onBack }: { momentId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const moment = useQuery({ queryKey: ["moment", momentId], queryFn: () => api.live.moment(momentId) });
  const m = moment.data;
  const snap = useQuery({
    queryKey: ["moment-snap", m?.slug],
    queryFn: () => api.live.snapshot(m!.slug),
    enabled: !!m?.slug,
    refetchInterval: 3000,
  });

  const setStatus = useMutation({
    mutationFn: (status: string) => api.live.updateMoment(momentId, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["moment", momentId] }),
  });
  const invalidate = () => { qc.invalidateQueries({ queryKey: ["moment", momentId] }); qc.invalidateQueries({ queryKey: ["moment-snap", m?.slug] }); };

  if (!m) return <Layout><p className="text-muted-foreground">Loading…</p></Layout>;
  const displayUrl = `/live/${m.slug}`;

  return (
    <Layout>
      <button onClick={onBack} className="mb-3 text-sm text-muted-foreground hover:text-foreground">← All live events</button>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{m.name}</h1>
          <Badge variant={m.status === "live" ? "default" : "secondary"} className="capitalize">{m.status}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {(["draft", "live", "ended"] as const).map((s) => (
            <Button key={s} size="sm" variant={m.status === s ? "default" : "outline"} onClick={() => setStatus.mutate(s)} className="capitalize">{s}</Button>
          ))}
          <a href={displayUrl} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><ExternalLink className="h-4 w-4" /> Open display</Button></a>
        </div>
      </div>

      {/* Live totals */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Raised" value={money(snap.data?.raised_cents ?? 0)} />
        <Stat label="Gifts" value={String(snap.data?.gift_count ?? 0)} />
        <Stat label="Donors" value={String(snap.data?.donor_count ?? 0)} />
        <Stat label="Goal" value={money(snap.data?.goal_cents ?? 0)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <RecordGift moment={m} onDone={invalidate} />
        <LevelsPanel moment={m} onChange={invalidate} />
      </div>
    </Layout>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card><CardContent className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </CardContent></Card>
  );
}

const PRESETS = [100, 250, 500, 1000, 2500, 5000];

function RecordGift({ moment, onDone }: { moment: LiveMoment; onDone: () => void }) {
  const [amount, setAmount] = useState("");
  const [email, setEmail] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [kind, setKind] = useState("pledge");
  const [levelId, setLevelId] = useState("");

  const record = useMutation({
    mutationFn: () => api.live.recordGift(moment.id, {
      email, first_name: first, last_name: last,
      amount_cents: Math.round(parseFloat(amount || "0") * 100),
      kind, level_id: levelId || undefined, method: kind === "paid" ? "card" : undefined,
    }),
    onSuccess: (r) => { toast.success(`Recorded ${r.kind === "pledge" ? "pledge" : "gift"} — the display just updated`); setAmount(""); setEmail(""); setFirst(""); setLast(""); setLevelId(""); onDone(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Record a paddle gift</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PRESETS.map((a) => (
            <button key={a} onClick={() => setAmount(String(a))}
              className={`rounded-lg border py-2 text-sm font-medium transition-colors hover:bg-accent ${amount === String(a) ? "border-primary bg-primary/5 text-primary" : ""}`}>${a}</button>
          ))}
        </div>
        <div><Label>Amount ($)</Label><Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1000" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="donor@example.com" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Type</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pledge">Pledge (collect later)</SelectItem>
                <SelectItem value="paid">Paid now</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Fund-a-need level</Label>
            <Select value={levelId} onValueChange={setLevelId}>
              <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
              <SelectContent>
                {(moment.levels ?? []).map((l) => <SelectItem key={l.id} value={l.id}>{money(l.amount_cents)} · {l.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Button className="w-full" size="lg" disabled={!amount || !email || record.isPending} onClick={() => record.mutate()}>
          <Radio className="h-4 w-4" /> {record.isPending ? "Recording…" : "Record gift"}
        </Button>
      </CardContent>
    </Card>
  );
}

function LevelsPanel({ moment, onChange }: { moment: LiveMoment; onChange: () => void }) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [qty, setQty] = useState("");
  const add = useMutation({
    mutationFn: () => api.live.addLevel(moment.id, { label, amount_cents: Math.round(parseFloat(amount || "0") * 100), goal_qty: parseInt(qty || "0", 10) }),
    onSuccess: () => { setLabel(""); setAmount(""); setQty(""); onChange(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.live.deleteLevel(id), onSuccess: onChange });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Fund-a-need levels</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {(moment.levels ?? []).map((l) => (
          <div key={l.id} className="flex items-center justify-between rounded-lg border p-2 text-sm">
            <span><span className="font-medium">{money(l.amount_cents)}</span> · {l.label}{l.goal_qty > 0 ? ` (×${l.goal_qty})` : ""}</span>
            <button onClick={() => remove.mutate(l.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        {(moment.levels ?? []).length === 0 && <p className="text-sm text-muted-foreground">No levels yet.</p>}
        <div className="space-y-2 border-t pt-3">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Send a kid to camp" />
          <div className="grid grid-cols-2 gap-2">
            <Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount $" />
            <Input type="number" min="0" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Target qty" />
          </div>
          <Button variant="outline" className="w-full" disabled={!label || !amount || add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" /> Add level</Button>
        </div>
      </CardContent>
    </Card>
  );
}
