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
import { useStripeCard, StripeCardField } from "@/components/StripeCard";

const DEFAULT_PRESETS = [2500, 5000, 10000, 25000];

export function PublicDonate() {
  const { slug = "" } = useParams();
  const page = useQuery({ queryKey: ["public-donate", slug], queryFn: () => api.publicGiving.page(slug), retry: false });

  const [amount, setAmount] = useState(5000);
  const [custom, setCustom] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const donate = useMutation({
    mutationFn: async () => {
      const token = await card.tokenize();
      return api.publicGiving.donate({
        page_slug: slug, email, first_name: first, last_name: last,
        amount_cents: custom ? Math.round(parseFloat(custom) * 100) : amount,
        recurring, frequency: recurring ? "month" : undefined,
        gift_card_code: giftCode.trim() || undefined,
        method: card.enabled ? "card" : undefined, token,
        captcha_token: captcha || undefined,
      });
    },
  });

  if (page.isLoading) return <PublicShell><p className="text-center text-muted-foreground">Loading…</p></PublicShell>;
  if (page.isError || !page.data) return <PublicShell><p className="text-center text-muted-foreground">This donation page isn’t available.</p></PublicShell>;
  const p = page.data;
  if (donate.isSuccess) {
    return <PublicShell><PublicSuccess title="Thank you for your gift!" note={`Your ${recurring ? "monthly " : ""}donation of ${money(donate.data.amount_cents)} keeps the treats coming.`} event="donation_complete" eventParams={{ value: donate.data.amount_cents / 100, recurring, page: slug }} /></PublicShell>;
  }
  const presets = p.config?.preset_amounts?.length ? p.config.preset_amounts : DEFAULT_PRESETS;
  const effective = custom ? Math.round((parseFloat(custom) || 0) * 100) : amount;

  return (
    <PublicShell>
      <h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1>
      {p.intro && <p className="mt-2 text-muted-foreground">{p.intro}</p>}

      <div className="mt-6 space-y-5">
        <div>
          <Label>Choose an amount</Label>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {presets.map((a) => (
              <button key={a} onClick={() => { setAmount(a); setCustom(""); }}
                className={cn("rounded-lg border py-2 text-sm font-medium transition-colors hover:bg-accent",
                  !custom && amount === a ? "border-primary bg-primary/5 text-primary" : "")}>
                {money(a)}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-sm text-muted-foreground">or</span>
            <Input type="number" min="1" placeholder="Custom amount" value={custom} onChange={(e) => setCustom(e.target.value)} className="max-w-[10rem]" />
          </div>
        </div>

        {p.allow_recurring && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
            Make this a monthly gift
          </label>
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
