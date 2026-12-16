import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { api, money } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { useStripeCard, StripeCardField } from "@/components/StripeCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const PERKS: Record<string, string[]> = {
  basic: ["Member newsletter", "Adoption fair invites", "10% treat-shop discount"],
  builder: ["Everything in Kitten", "Chonk sticker pack", "Free Kitten Mittens", "Early event access"],
  epic: ["Everything in Housecat", "Embroidered cat bandana", "VIP catnip lounge & gala seats"],
};

export function PublicJoin() {
  const types = useQuery({ queryKey: ["public-mtypes"], queryFn: api.publicMemberships.types, retry: false });
  const [typeId, setTypeId] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const join = useMutation({
    mutationFn: async () => {
      const token = card.enabled ? await card.tokenize() : undefined;
      return api.publicMemberships.join({ email, first_name: first, last_name: last, type_id: typeId, method: card.enabled ? "card" : undefined, token, captcha_token: captcha || undefined });
    },
  });

  const list = (types.data ?? []).slice().sort((a, b) => a.price_cents - b.price_cents);
  if (join.isSuccess) {
    const chosen = list.find((t) => t.id === typeId);
    return <PublicShell><PublicSuccess title="Welcome to Chonk!" note="Your membership is active. Check your email for a welcome message." event="membership_join" eventParams={{ type_id: typeId, value: chosen ? chosen.price_cents / 100 : undefined }} /></PublicShell>;
  }

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Become a member</h1>
      <p className="mt-2 text-muted-foreground">Join the club and help keep every cat fed, treated, and thoroughly napped.</p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {list.map((t) => (
          <button key={t.id} onClick={() => setTypeId(t.id)}
            className={cn("flex flex-col rounded-xl border p-4 text-left transition-colors hover:border-primary/50",
              typeId === t.id ? "border-primary ring-1 ring-primary" : "")}>
            <span className="text-sm font-semibold">{t.name}</span>
            <span className="mt-1 text-2xl font-semibold tracking-tight">{money(t.price_cents)}<span className="text-sm font-normal text-muted-foreground">/{t.duration_unit ?? "yr"}</span></span>
            <ul className="mt-3 space-y-1.5">
              {(PERKS[t.tier ?? ""] ?? []).map((perk) => (
                <li key={perk} className="flex items-start gap-1.5 text-xs text-muted-foreground"><Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />{perk}</li>
              ))}
            </ul>
          </button>
        ))}
      </div>

      <div className="mt-6 space-y-4 border-t pt-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        {typeId !== "" && <StripeCardField cardRef={card.ref} />}
        <Turnstile onToken={setCaptcha} action="join" />
        {join.isError && <p className="text-sm text-destructive">{join.error instanceof Error ? join.error.message : "Something went wrong."}</p>}
        <Button className="w-full" size="lg" disabled={!email || !typeId || join.isPending || (captchaRequired && !captcha)} onClick={() => join.mutate()}>
          {join.isPending ? "Joining…" : typeId ? `Join as ${list.find((t) => t.id === typeId)?.name}` : "Choose a membership"}
        </Button>
        {!card.enabled && <p className="text-center text-xs text-muted-foreground">Secure demo checkout · no real charge</p>}
      </div>
    </PublicShell>
  );
}
