import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money, type AuctionItem } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { PartyPopper } from "lucide-react";

// Public silent-auction bidding page (mobile). Polls item state every 3s so bids
// and outbids surface without a reload.
export function LiveAuction() {
  const { slug = "" } = useParams();
  const qc = useQueryClient();
  const items = useQuery({
    queryKey: ["public-auction", slug],
    queryFn: () => api.auction.publicItems(slug),
    refetchInterval: 3000, // polling backstop
    retry: false,
  });
  const [email, setEmail] = useState("");
  const [myBids, setMyBids] = useState<Record<string, number>>({});
  const [captcha, setCaptcha] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const captchaRequired = useCaptchaRequired();

  // Instant updates: the moment's SSE stream fires on every bid/sale; refetch items.
  useEffect(() => {
    if (!slug) return;
    const es = new EventSource(api.live.streamUrl(slug));
    es.onmessage = () => qc.invalidateQueries({ queryKey: ["public-auction", slug] });
    return () => es.close();
  }, [slug, qc]);

  if (items.isError) return <PublicShell><p className="text-center text-muted-foreground">This auction isn’t available.</p></PublicShell>;
  const list = items.data ?? [];

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Auction</h1>
      <p className="mt-2 text-muted-foreground">Bid to keep the cats chonky.</p>
      <div className="mt-4">
        <Label>Your email</Label>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <p className="mt-1 text-xs text-muted-foreground">We’ll text you if you’re outbid.</p>
        <Turnstile onToken={setCaptcha} action="bid" resetSignal={resetSignal} />
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {list.map((it) => (
          <AuctionCard key={it.id} item={it} email={email}
            captcha={captcha} captchaRequired={captchaRequired}
            myBid={myBids[it.id]}
            onBid={(amt) => { setMyBids((m) => ({ ...m, [it.id]: amt })); setResetSignal((s) => s + 1); }} />
        ))}
        {list.length === 0 && <p className="text-sm text-muted-foreground">No items yet.</p>}
      </div>
    </PublicShell>
  );
}

function AuctionCard({ item, email, myBid, onBid, captcha, captchaRequired }: { item: AuctionItem; email: string; myBid?: number; onBid: (amt: number) => void; captcha: string; captchaRequired: boolean }) {
  const [amount, setAmount] = useState("");
  const cents = amount ? Math.round(parseFloat(amount) * 100) : 0;
  const bid = useMutation({
    mutationFn: () => api.auction.bid(item.id, { email, amount_cents: cents, captcha_token: captcha || undefined }),
    onSuccess: () => { onBid(cents); setAmount(""); },
  });

  const sold = item.status === "sold";
  const closed = item.status === "closed";
  const winning = myBid !== undefined && item.current_bid_cents <= myBid;
  const outbid = myBid !== undefined && item.current_bid_cents > myBid;

  return (
    <div className="flex flex-col rounded-xl border p-4">
      {item.image_url && <img src={item.image_url} alt={item.name} className="mb-3 h-36 w-full rounded-lg object-cover" />}
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{item.name}</p>
        {item.category === "live" && <span className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 text-xs text-violet-700">live</span>}
      </div>
      {item.description && <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>}
      {item.fair_market_value_cents > 0 && <p className="mt-1 text-xs text-muted-foreground">Value {money(item.fair_market_value_cents)}</p>}

      <div className="mt-3 rounded-lg bg-muted/50 p-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Current bid</span>
          <span className="text-lg font-bold tabular-nums">{item.current_bid_cents > 0 ? money(item.current_bid_cents) : "—"}</span>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{item.bid_count} bid{item.bid_count === 1 ? "" : "s"}{item.high_bidder_name ? ` · high: ${item.high_bidder_name}` : ""}</span>
        </div>
      </div>

      {sold ? (
        <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-center text-sm font-medium text-emerald-700">Sold for {money(item.sold_cents ?? 0)}{item.winner_name ? ` · ${item.winner_name}` : ""}</p>
      ) : closed ? (
        <p className="mt-3 text-center text-sm text-muted-foreground">Bidding closed</p>
      ) : (
        <>
          {winning && <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-600">You’re the high bidder <PartyPopper className="h-4 w-4" /></p>}
          {outbid && <p className="mt-2 text-sm font-medium text-destructive">You’ve been outbid — bid again!</p>}
          <div className="mt-2 flex gap-2">
            <Input type="number" min={item.min_next_bid_cents / 100} step="1" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder={`${(item.min_next_bid_cents / 100).toFixed(0)}+`} />
            <Button disabled={!email || cents < item.min_next_bid_cents || bid.isPending || (captchaRequired && !captcha)} onClick={() => bid.mutate()}>
              {bid.isPending ? "…" : "Bid"}
            </Button>
          </div>
          <p className={cn("mt-1 text-xs", bid.isError ? "text-destructive" : "text-muted-foreground")}>
            {bid.isError ? (bid.error instanceof Error ? bid.error.message : "Bid failed") : `Min next bid ${money(item.min_next_bid_cents)}`}
          </p>
        </>
      )}
    </div>
  );
}
