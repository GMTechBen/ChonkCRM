import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CloudOff, Eye, EyeOff, ExternalLink, FileText, Gavel, Palette, Plus, Radio, Trash2 } from "lucide-react";
import { api, money, uploadImage, type LiveMoment, type AuctionItem } from "@/lib/api";
import { useGiftQueue, type QueuedGift } from "@/lib/offlineQueue";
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
      {(() => {
        const all = moments.data ?? [];
        const active = all.filter((m) => m.status !== "ended");
        const past = all.filter((m) => m.status === "ended");
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {active.map((m) => <MomentCard key={m.id} m={m} onOpen={() => setSelected(m.id)} />)}
              {all.length === 0 && <p className="text-sm text-muted-foreground">No live events yet. Create one to get started.</p>}
            </div>
            {past.length > 0 && (
              <div className="mt-8">
                <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Past events</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {past.map((m) => <MomentCard key={m.id} m={m} onOpen={() => setSelected(m.id)} />)}
                </div>
              </div>
            )}
          </>
        );
      })()}
    </Layout>
  );
}

function MomentCard({ m, onOpen }: { m: LiveMoment; onOpen: () => void }) {
  const pct = m.goal_cents && m.goal_cents > 0 ? Math.min(100, Math.round(((m.raised_cents ?? 0) / m.goal_cents) * 100)) : 0;
  return (
    <Card className="cursor-pointer transition-colors hover:border-primary/50" onClick={onOpen}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <span className="font-semibold">{m.name}</span>
          <Badge variant={m.status === "live" ? "default" : "secondary"} className="capitalize">{m.status}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">/{m.slug}</p>
        {(m.goal_cents ?? 0) > 0 && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="font-medium tabular-nums">{money(m.raised_cents ?? 0)}</span>
              <span className="text-muted-foreground">of {money(m.goal_cents ?? 0)}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
          </div>
        )}
        {m.match_multiplier > 1 && <p className="mt-2 text-xs text-amber-600">{m.match_multiplier}× match · {money(m.match_pool_cents)} pool</p>}
      </CardContent>
    </Card>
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
  const [keyword, setKeyword] = useState("");
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns, enabled: open });

  const create = useMutation({
    mutationFn: () => api.live.createMoment({
      name, slug: slug || slugify(name), campaign_id: campaignId,
      match_pool_cents: Math.round(parseFloat(pool || "0") * 100), match_multiplier: parseFloat(mult || "1"),
      text_keyword: keyword.trim() || undefined,
    }),
    onSuccess: () => { toast.success("Live event created"); qc.invalidateQueries({ queryKey: ["moments"] }); setOpen(false); setName(""); setSlug(""); setCampaignId(""); setPool(""); setMult("1"); setKeyword(""); },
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
          <div><Label>Text-to-give keyword</Label><Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="GALA (donors text “GALA 100”)" /></div>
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
          <DisplaySettings moment={m} onSaved={invalidate} />
          <ReportDialog moment={m} onChange={invalidate} />
          <SettlementDialog moment={m} />
          <a href={displayUrl} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><ExternalLink className="h-4 w-4" /> Display</Button></a>
          <a href={`/live/${m.slug}/board`} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><Gavel className="h-4 w-4" /> Auction board</Button></a>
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
        <div className="space-y-6">
          <RecordGift moment={m} onDone={invalidate} />
          <ModerationFeed moment={m} onChange={invalidate} />
        </div>
        <div className="space-y-6">
          <LevelsPanel moment={m} onChange={invalidate} />
          <PaddlesPanel moment={m} />
        </div>
      </div>
      <div className="mt-6">
        <AuctionPanel moment={m} onChange={invalidate} />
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
  const [anon, setAnon] = useState(false);
  const [paddle, setPaddle] = useState("");
  const [saving, setSaving] = useState(false);
  const paddleNum = parseInt(paddle || "0", 10);

  // Offline-resilient send: queued to localStorage and retried if the network drops.
  const queue = useGiftQueue(moment.id, (g: QueuedGift) => api.live.recordGift(moment.id, g).then(() => onDone()));

  const reset = () => { setAmount(""); setEmail(""); setFirst(""); setLast(""); setLevelId(""); setAnon(false); setPaddle(""); };

  const submit = async () => {
    const gift: QueuedGift = {
      email: email || undefined, first_name: first, last_name: last,
      amount_cents: Math.round(parseFloat(amount || "0") * 100),
      kind, level_id: levelId || undefined, anonymous: anon,
      paddle_number: paddleNum > 0 ? paddleNum : undefined,
    };
    setSaving(true);
    try {
      const r = await api.live.recordGift(moment.id, { ...gift, method: kind === "paid" ? "card" : undefined });
      toast.success(`Recorded ${r.kind === "pledge" ? "pledge" : "gift"} — the display just updated`);
      onDone();
      reset();
    } catch (e) {
      // Network/offline: stash it so it isn't lost; it flushes when back online.
      if (!navigator.onLine || (e instanceof TypeError)) {
        queue.enqueue(gift);
        toast.message("Saved offline — will send when reconnected");
        reset();
      } else {
        toast.error(e instanceof Error ? e.message : "Failed");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-sm">Record a paddle gift</CardTitle>
        {queue.count > 0 && (
          <button onClick={() => queue.flush()} className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-500/25">
            <CloudOff className="h-3.5 w-3.5" /> {queue.count} queued · retry
          </button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PRESETS.map((a) => (
            <button key={a} onClick={() => setAmount(String(a))}
              className={`rounded-lg border py-2 text-sm font-medium transition-colors hover:bg-accent ${amount === String(a) ? "border-primary bg-primary/5 text-primary" : ""}`}>${a}</button>
          ))}
        </div>
        <div><Label>Amount ($)</Label><Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1000" /></div>
        <div><Label>Paddle # <span className="text-muted-foreground">(auctioneer — resolves the donor)</span></Label><Input type="number" min="0" value={paddle} onChange={(e) => setPaddle(e.target.value)} placeholder="e.g. 42" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email {paddleNum > 0 && <span className="text-muted-foreground">(optional with paddle)</span>}</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="donor@example.com" /></div>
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
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Anonymous (hide donor name on screen)
        </label>
        <Button className="w-full" size="lg" disabled={!amount || (!email && paddleNum <= 0) || saving} onClick={submit}>
          <Radio className="h-4 w-4" /> {saving ? "Recording…" : "Record gift"}
        </Button>
      </CardContent>
    </Card>
  );
}

function ModerationFeed({ moment, onChange }: { moment: LiveMoment; onChange: () => void }) {
  const feed = useQuery({ queryKey: ["moment-feed", moment.id], queryFn: () => api.live.feed(moment.id), refetchInterval: 4000 });
  const moderate = useMutation({
    mutationFn: (v: { kind: string; gift_id: string; hidden: boolean }) => api.live.moderate(moment.id, v),
    onSuccess: () => { feed.refetch(); onChange(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Live feed · moderate</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {(feed.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No gifts yet.</p>}
        {(feed.data ?? []).map((f) => (
          <div key={f.id} className={`flex items-center justify-between rounded-lg border p-2 text-sm ${f.hidden ? "opacity-50" : ""}`}>
            <span className="min-w-0 truncate">
              <span className="font-medium">{money(f.amount_cents)}</span> · {f.name}
              {f.anonymous && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-xs">anon</span>}
              {f.kind === "pledge" && <span className="ml-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700">pledge</span>}
            </span>
            <button title={f.hidden ? "Show on screen" : "Hide from screen"}
              onClick={() => moderate.mutate({ kind: f.kind, gift_id: f.id, hidden: !f.hidden })}
              className="ml-2 shrink-0 text-muted-foreground hover:text-foreground">
              {f.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        ))}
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

function PaddlesPanel({ moment }: { moment: LiveMoment }) {
  const qc = useQueryClient();
  const paddles = useQuery({ queryKey: ["paddles", moment.id], queryFn: () => api.live.paddles(moment.id) });
  const [num, setNum] = useState("");
  const [email, setEmail] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [lookupNum, setLookupNum] = useState("");
  const [found, setFound] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["paddles", moment.id] });
  const assign = useMutation({
    mutationFn: () => api.live.assignPaddle(moment.id, { paddle_number: parseInt(num, 10), email, first_name: first, last_name: last }),
    onSuccess: () => { setNum(""); setEmail(""); setFirst(""); setLast(""); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({ mutationFn: (id: string) => api.live.deletePaddle(id), onSuccess: refresh });

  const lookup = async () => {
    setFound(null);
    try {
      const p = await api.live.lookupPaddle(moment.id, parseInt(lookupNum, 10));
      setFound(`#${p.paddle_number} → ${p.contact_name}`);
    } catch {
      setFound("No paddle with that number");
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Paddles · auctioneer lookup</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input type="number" min="1" value={lookupNum} onChange={(e) => setLookupNum(e.target.value)} placeholder="Look up paddle #" />
          <Button variant="outline" disabled={!lookupNum} onClick={lookup}>Find</Button>
        </div>
        {found && <p className="text-sm font-medium">{found}</p>}

        <div className="max-h-40 space-y-1.5 overflow-auto">
          {(paddles.data ?? []).map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-lg border p-2 text-sm">
              <span><span className="font-medium">#{p.paddle_number}</span> · {p.contact_name}</span>
              <button onClick={() => remove.mutate(p.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {(paddles.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No paddles assigned.</p>}
        </div>

        <div className="space-y-2 border-t pt-3">
          <div className="grid grid-cols-3 gap-2">
            <Input type="number" min="1" value={num} onChange={(e) => setNum(e.target.value)} placeholder="#" />
            <Input className="col-span-2" value={first} onChange={(e) => setFirst(e.target.value)} placeholder="First" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Last" />
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
          </div>
          <Button variant="outline" className="w-full" disabled={!num || !email || assign.isPending} onClick={() => assign.mutate()}><Plus className="h-4 w-4" /> Assign paddle</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AuctionPanel({ moment, onChange }: { moment: LiveMoment; onChange: () => void }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ["auction", moment.id], queryFn: () => api.auction.items(moment.id), refetchInterval: 4000 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["auction", moment.id] }); onChange(); };

  const [name, setName] = useState("");
  const [category, setCategory] = useState("silent");
  const [start, setStart] = useState("");
  const [incr, setIncr] = useState("");
  const [img, setImg] = useState("");
  const add = useMutation({
    mutationFn: () => api.auction.createItem(moment.id, {
      name, category,
      starting_bid_cents: Math.round(parseFloat(start || "0") * 100),
      min_increment_cents: Math.round(parseFloat(incr || "5") * 100),
      image_url: img.trim() || undefined,
    }),
    onSuccess: () => { setName(""); setStart(""); setIncr(""); setImg(""); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const close = useMutation({ mutationFn: (id: string) => api.auction.close(id), onSuccess: () => { toast.success("Item closed & awarded"); refresh(); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Failed") });
  const del = useMutation({ mutationFn: (id: string) => api.auction.deleteItem(id), onSuccess: refresh });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Auction items</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          {(items.data ?? []).map((it) => (
            <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{it.name}</span>
                <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs capitalize">{it.category}</span>
                <span className="ml-2 text-muted-foreground">
                  {it.status === "sold" ? `Sold ${money(it.sold_cents ?? 0)} · ${it.winner_name}` :
                   it.current_bid_cents > 0 ? `High ${money(it.current_bid_cents)} · ${it.high_bidder_name} (${it.bid_count})` :
                   `Start ${money(it.starting_bid_cents)}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {it.status === "open" && it.bid_count > 0 && <BidsDialog item={it} onChange={refresh} />}
                {it.status === "open" && it.category === "silent" && (
                  <Button size="sm" variant="outline" onClick={() => close.mutate(it.id)} disabled={close.isPending}>Close & award</Button>
                )}
                {it.status === "open" && it.category === "live" && <SellControl item={it} onSold={refresh} />}
                <button onClick={() => del.mutate(it.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
          ))}
          {(items.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No items yet.</p>}
        </div>

        <div className="grid gap-2 border-t pt-3 sm:grid-cols-6">
          <Input className="sm:col-span-2" value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" />
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="silent">Silent</SelectItem><SelectItem value="live">Live</SelectItem></SelectContent>
          </Select>
          <Input type="number" min="0" value={start} onChange={(e) => setStart(e.target.value)} placeholder="Start $" />
          <Input type="number" min="1" value={incr} onChange={(e) => setIncr(e.target.value)} placeholder="Incr $" />
          <Button disabled={!name || add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" /> Add</Button>
          <div className="sm:col-span-6"><ImageUploadField label="Item image (optional)" value={img} onChange={setImg} /></div>
        </div>
      </CardContent>
    </Card>
  );
}

function SellControl({ item, onSold }: { item: AuctionItem; onSold: () => void }) {
  const [open, setOpen] = useState(false);
  const [paddle, setPaddle] = useState("");
  const [amount, setAmount] = useState("");
  const sell = useMutation({
    mutationFn: () => api.auction.sell(item.id, { paddle_number: parseInt(paddle || "0", 10), sold_cents: Math.round(parseFloat(amount || "0") * 100) }),
    onSuccess: () => { toast.success("Hammered!"); setOpen(false); onSold(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Sell</Button>;
  return (
    <span className="flex items-center gap-1">
      <Input className="w-20" type="number" value={paddle} onChange={(e) => setPaddle(e.target.value)} placeholder="Paddle#" />
      <Input className="w-24" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$" />
      <Button size="sm" disabled={!paddle || !amount || sell.isPending} onClick={() => sell.mutate()}>Hammer</Button>
    </span>
  );
}

const FONTS = ["", "Georgia, serif", "'Helvetica Neue', Arial, sans-serif", "'Courier New', monospace", "Impact, sans-serif", "'Trebuchet MS', sans-serif"];

function ImageUploadField({ label, value, onChange }: { label: string; value: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { const { url } = await uploadImage(f); onChange(url); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Upload failed"); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        {value && <img src={value} alt="" className="h-10 w-10 rounded object-cover" />}
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Image URL or upload →" />
        <label className="shrink-0">
          <input type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          <span className="inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm hover:bg-accent">{busy ? "…" : "Upload"}</span>
        </label>
        {value && <button onClick={() => onChange("")} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>}
      </div>
    </div>
  );
}

function DisplaySettings({ moment, onSaved }: { moment: LiveMoment; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  // Prefill from the current snapshot's config.
  const snap = useQuery({ queryKey: ["moment-snap", moment.slug], queryFn: () => api.live.snapshot(moment.slug), enabled: open });
  const cfg = snap.data?.config ?? {};
  const [c, setC] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setC((p) => ({ ...p, [k]: v }));
  // Sync once config loads.
  const [synced, setSynced] = useState("");
  if (open && snap.data && synced !== moment.id) {
    setC({
      headline: cfg.headline ?? "", subhead: cfg.subhead ?? "", accent: cfg.accent ?? "#34d399",
      bg_color: cfg.bg_color ?? "", bg_image: cfg.bg_image ?? "", font: cfg.font ?? "", text_color: cfg.text_color ?? "",
    });
    setSynced(moment.id);
  }

  const save = useMutation({
    mutationFn: () => api.live.updateMoment(moment.id, { display_config: c }),
    onSuccess: () => { toast.success("Display updated"); setOpen(false); setSynced(""); onSaved(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSynced(""); }}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Palette className="h-4 w-4" /> Display</Button></DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-auto">
        <DialogHeader><DialogTitle>Display theme &amp; branding</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Headline</Label><Input value={c.headline ?? ""} onChange={(e) => set("headline", e.target.value)} placeholder={moment.name} /></div>
          <div><Label>Subhead</Label><Input value={c.subhead ?? ""} onChange={(e) => set("subhead", e.target.value)} placeholder="Chonk Cat Collective" /></div>
          <div className="grid grid-cols-2 gap-3">
            <ColorField label="Accent" value={c.accent ?? "#34d399"} onChange={(v) => set("accent", v)} />
            <ColorField label="Text color" value={c.text_color || "#ffffff"} onChange={(v) => set("text_color", v)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ColorField label="Background color" value={c.bg_color || "#0a0a0a"} onChange={(v) => set("bg_color", v)} />
            <div>
              <Label>Font</Label>
              <Select value={c.font ?? ""} onValueChange={(v) => set("font", v)}>
                <SelectTrigger><SelectValue placeholder="Default" /></SelectTrigger>
                <SelectContent>{FONTS.map((f) => <SelectItem key={f || "default"} value={f}>{f ? f.split(",")[0].replace(/'/g, "") : "Default"}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <ImageUploadField label="Background image" value={c.bg_image ?? ""} onChange={(v) => set("bg_image", v)} />
          <p className="text-xs text-muted-foreground">A background image overrides the background color. Open the display in a new tab to preview.</p>
        </div>
        <DialogFooter>
          <a href={`/live/${moment.slug}`} target="_blank" rel="noreferrer" className="mr-auto text-sm text-muted-foreground hover:text-foreground">Preview ↗</a>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-10 shrink-0 rounded border" />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="font-mono" />
      </div>
    </div>
  );
}

function ReportDialog({ moment, onChange }: { moment: LiveMoment; onChange: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const report = useQuery({ queryKey: ["moment-report", moment.id], queryFn: () => api.live.report(moment.id), enabled: open });
  const r = report.data;

  const collect = useMutation({
    mutationFn: () => api.live.collect(moment.id, { method: "card" }),
    onSuccess: (res) => {
      toast.success(`Collected ${money(res.total_cents)} across ${res.collected} pledge${res.collected === 1 ? "" : "s"}`);
      qc.invalidateQueries({ queryKey: ["moment-report", moment.id] });
      onChange();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const downloadCsv = () => {
    if (!r) return;
    const rows = [["Name", "Email", "Phone", "Amount"], ...r.outstanding.map((o) => [o.name, o.email, o.phone, (o.amount_cents / 100).toFixed(2)])];
    const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `${moment.slug}-outstanding.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><FileText className="h-4 w-4" /> Report</Button></DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Reconciliation &amp; settlement — {moment.name}</DialogTitle></DialogHeader>
        {!r ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Total" value={money(r.total_cents)} />
              <Stat label="Paid" value={money(r.paid_cents)} />
              <Stat label="Pledged" value={money(r.committed_cents)} />
              <Stat label="Matched" value={money(r.matched_cents)} />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Outstanding to collect — {money(r.outstanding_cents)} ({r.outstanding.length})</h3>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={r.outstanding.length === 0} onClick={downloadCsv}>CSV</Button>
                  <Button size="sm" disabled={r.outstanding.length === 0 || collect.isPending} onClick={() => collect.mutate()}>{collect.isPending ? "Collecting…" : "Collect all"}</Button>
                </div>
              </div>
              <div className="space-y-1">
                {r.outstanding.map((o) => (
                  <div key={o.contact_id + o.amount_cents} className="flex items-center justify-between rounded border p-2 text-sm">
                    <span className="min-w-0 truncate">{o.name} <span className="text-muted-foreground">{o.email || o.phone}</span></span>
                    <span className="font-medium tabular-nums">{money(o.amount_cents)}</span>
                  </div>
                ))}
                {r.outstanding.length === 0 && <p className="text-sm text-muted-foreground">Nothing outstanding — all collected.</p>}
              </div>
            </div>

            {r.auction_results.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Auction results</h3>
                <div className="space-y-1">
                  {r.auction_results.map((a, i) => (
                    <div key={i} className="flex items-center justify-between rounded border p-2 text-sm">
                      <span className="min-w-0 truncate">{a.item} <span className="text-muted-foreground">→ {a.winner || "—"}</span></span>
                      <span className="font-medium tabular-nums">{money(a.amount_cents)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SettlementDialog({ moment }: { moment: LiveMoment }) {
  const [open, setOpen] = useState(false);
  const st = useQuery({ queryKey: ["settlement", moment.id], queryFn: () => api.live.settlement(moment.id), enabled: open });
  const winners = st.data ?? [];
  const grand = winners.reduce((s, w) => s + w.total_cents, 0);

  const email = useMutation({
    mutationFn: () => api.auction.emailStatements(moment.id),
    onSuccess: (res) => toast.success(`Emailed ${res.sent} statement${res.sent === 1 ? "" : "s"}`),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const downloadCsv = () => {
    const rows = [["Winner", "Email", "Phone", "Items", "Total"],
      ...winners.map((w) => [w.name, w.email, w.phone, w.items.map((i) => i.name).join("; "), (w.total_cents / 100).toFixed(2)])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `${moment.slug}-settlement.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Gavel className="h-4 w-4" /> Settlement</Button></DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Auction settlement — {moment.name}</DialogTitle></DialogHeader>
        {!st.data ? <p className="text-sm text-muted-foreground">Loading…</p> : winners.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sold items yet.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">{winners.length} winner{winners.length === 1 ? "" : "s"} · {money(grand)} total</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={downloadCsv}>CSV</Button>
                <Button size="sm" disabled={email.isPending} onClick={() => email.mutate()}>{email.isPending ? "Sending…" : "Email statements"}</Button>
              </div>
            </div>
            {winners.map((w) => (
              <div key={w.contact_id} className="rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{w.name} <span className="text-sm text-muted-foreground">{w.email || w.phone}</span></span>
                  <span className="font-semibold tabular-nums">{money(w.total_cents)}</span>
                </div>
                <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                  {w.items.map((it, i) => (
                    <li key={i} className="flex items-center justify-between"><span>{it.name}</span><span className="tabular-nums">{money(it.amount_cents)}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function BidsDialog({ item, onChange }: { item: AuctionItem; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const detail = useQuery({ queryKey: ["auction-item", item.id], queryFn: () => api.auction.item(item.id), enabled: open });
  const voidBid = useMutation({
    mutationFn: (bidId: string) => api.auction.voidBid(bidId),
    onSuccess: () => { toast.success("Bid voided"); detail.refetch(); onChange(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const bids = detail.data?.bids ?? [];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Bids ({item.bid_count})</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Bids — {item.name}</DialogTitle></DialogHeader>
        <div className="space-y-1">
          {bids.map((b) => (
            <div key={b.id} className="flex items-center justify-between rounded border p-2 text-sm">
              <span>{b.contact_name} <span className="text-muted-foreground">{b.source}</span></span>
              <span className="flex items-center gap-3">
                <span className="font-medium tabular-nums">{money(b.amount_cents)}</span>
                <button title="Void bid" onClick={() => voidBid.mutate(b.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
              </span>
            </div>
          ))}
          {bids.length === 0 && <p className="text-sm text-muted-foreground">No bids.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
