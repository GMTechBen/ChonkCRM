import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useStripeCard, StripeCardField } from "@/components/StripeCard";

// Generic, reusable general-donation landing (no donation-page slug). Submits a
// guest gift via the shared /public/donations endpoint. Preset amounts, one-time
// vs monthly, optional chapter designation, gift card, Stripe card field, and
// Turnstile captcha — all degrade gracefully when the related service is off.
const PRESETS = [2500, 5000, 10000, 25000];

export function PublicDonateGeneral() {
  const chapters = useQuery({ queryKey: ["public-chapters"], queryFn: api.chapters, retry: false });

  const [amount, setAmount] = useState(5000);
  const [custom, setCustom] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [chapterID, setChapterID] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();

  const effective = custom ? Math.round((parseFloat(custom) || 0) * 100) : amount;

  const donate = useMutation({
    mutationFn: async () => {
      const token = await card.tokenize();
      return api.publicGiving.donate({
        email, first_name: first, last_name: last,
        amount_cents: effective,
        recurring, frequency: recurring ? "month" : undefined,
        chapter_id: chapterID || undefined,
        gift_card_code: giftCode.trim() || undefined,
        method: card.enabled ? "card" : undefined, token,
        captcha_token: captcha || undefined,
      });
    },
  });

  if (donate.isSuccess) {
    return (
      <PublicShell>
        <PublicSuccess
          title="Thank you for your gift!"
          note={`Your ${recurring ? "monthly " : ""}donation of ${money(donate.data.amount_cents)} makes a real difference.`}
          event="donation_complete"
          eventParams={{ value: donate.data.amount_cents / 100, recurring, page: "general" }}
        />
      </PublicShell>
    );
  }

  const chapterList = chapters.data ?? [];

  return (
    <PublicShell>
      <h1 className="text-2xl font-semibold tracking-tight">Make a donation</h1>
      <p className="mt-2 text-muted-foreground">
        Your support powers everything we do. Give once or set up a recurring gift that fits your budget.
      </p>

      <div className="mt-6 space-y-5">
        <div>
          <Label>Choose an amount</Label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PRESETS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => { setAmount(a); setCustom(""); }}
                className={cn(
                  "rounded-lg border py-2 text-sm font-medium transition-colors hover:bg-accent",
                  !custom && amount === a ? "border-primary bg-primary/5 text-primary" : "",
                )}
              >
                {money(a)}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-sm text-muted-foreground">or</span>
            <Input type="number" min="1" placeholder="Custom amount" value={custom} onChange={(e) => setCustom(e.target.value)} className="max-w-[10rem]" />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
          Make this a monthly gift
        </label>

        {chapterList.length > 0 && (
          <div>
            <Label>Designate to (optional)</Label>
            <select
              value={chapterID}
              onChange={(e) => setChapterID(e.target.value)}
              className="mt-1.5 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">Where it's needed most</option>
              {chapterList.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><Label>Gift card code (optional)</Label><Input value={giftCode} onChange={(e) => setGiftCode(e.target.value.toUpperCase())} placeholder="CHONK-XXXX-XXXX-XXXX" className="font-mono" /></div>

        <StripeCardField cardRef={card.ref} />
        <Turnstile onToken={setCaptcha} action="donate" />
        {donate.isError && <p className="text-sm text-destructive">{donate.error instanceof Error ? donate.error.message : "Something went wrong."}</p>}
        <Button className="w-full" size="lg" disabled={!email || effective <= 0 || donate.isPending || (captchaRequired && !captcha)} onClick={() => donate.mutate()}>
          {donate.isPending ? "Processing…" : `Donate ${money(effective)}${recurring ? "/mo" : ""}`}
        </Button>
        {!card.enabled && <p className="text-center text-xs text-muted-foreground">Secure demo checkout · no real charge</p>}
      </div>
    </PublicShell>
  );
}
