import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { Flame } from "lucide-react";

const DEFAULT_PRESETS = [2500, 5000, 10000, 25000];

// Mobile give page reached by scanning the QR on the gala display. Posts to the
// moment's public give endpoint; the gift appears on the big screen instantly.
export function LiveGive() {
  const { slug = "" } = useParams();
  const snap = useQuery({ queryKey: ["live-give", slug], queryFn: () => api.live.snapshot(slug), retry: false });
  const [amount, setAmount] = useState(0);
  const [custom, setCustom] = useState("");
  const [levelId, setLevelId] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [anon, setAnon] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();

  const cents = custom ? Math.round(parseFloat(custom) * 100) : amount;
  const give = useMutation({
    mutationFn: () => api.live.give(slug, { email, first_name: first, last_name: last, amount_cents: cents, level_id: levelId || undefined, anonymous: anon, captcha_token: captcha || undefined }),
  });

  if (give.isSuccess) return <PublicShell><PublicSuccess title="Thank you for your gift!" note="Watch the big screen — your gift is on it now." event="donation_complete" eventParams={{ value: cents / 100, method: "live", page: slug }} /></PublicShell>;
  if (snap.isError) return <PublicShell><p className="text-center text-muted-foreground">This event isn’t available.</p></PublicShell>;

  const levels = snap.data?.levels ?? [];
  const presets = levels.length > 0 ? levels.map((l) => l.amount_cents) : DEFAULT_PRESETS;

  return (
    <PublicShell>
      <h1 className="text-2xl font-semibold tracking-tight">{snap.data?.name ?? "Give"}</h1>
      <p className="mt-2 text-muted-foreground">Every gift keeps the cats fed and chonky.</p>
      {snap.data && snap.data.match_multiplier > 1 && snap.data.matched_cents < snap.data.match_pool_cents && (
        <div className="mt-4 rounded-lg bg-amber-50 p-3 text-center text-sm font-medium text-amber-700">
          <span className="inline-flex items-center gap-1.5"><Flame className="h-4 w-4" /> Your gift is {snap.data.match_multiplier}× matched right now</span>
        </div>
      )}

      <div className="mt-6 space-y-5">
        <div>
          <Label>Choose an amount</Label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {presets.map((a, i) => (
              <button key={a + "-" + i} onClick={() => { setAmount(a); setCustom(""); setLevelId(levels[i]?.id ?? ""); }}
                className={cn("rounded-lg border py-2 text-sm font-medium transition-colors hover:bg-accent",
                  !custom && amount === a ? "border-primary bg-primary/5 text-primary" : "")}>
                {money(a)}{levels.length > 0 && <span className="block text-[11px] font-normal text-muted-foreground">{levels[i]?.label}</span>}
              </button>
            ))}
          </div>
          <Input className="mt-2" type="number" min="1" placeholder="Other amount" value={custom}
            onChange={(e) => { setCustom(e.target.value); setAmount(0); setLevelId(""); }} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Give anonymously (hide my name on screen)
        </label>

        <Turnstile onToken={setCaptcha} action="give" />
        {give.isError && <p className="text-sm text-destructive">{give.error instanceof Error ? give.error.message : "Something went wrong."}</p>}
        <Button className="w-full" size="lg" disabled={!email || cents <= 0 || give.isPending || (captchaRequired && !captcha)} onClick={() => give.mutate()}>
          {give.isPending ? "Giving…" : cents > 0 ? `Give ${money(cents)}` : "Choose an amount"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">Secure demo checkout · no real charge</p>
      </div>
    </PublicShell>
  );
}
