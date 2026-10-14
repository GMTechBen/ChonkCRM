import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ShoppingBag } from "lucide-react";
import { api, money, type Product } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { useStripeCard, StripeCardField } from "@/components/StripeCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PublicStore() {
  const products = useQuery({ queryKey: ["public-products"], queryFn: api.publicStore.products, retry: false });
  const [selected, setSelected] = useState<Product | null>(null);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [promo, setPromo] = useState("");
  const [discount, setDiscount] = useState(0);
  const variant = selected?.variants?.[0];
  const applyPromo = useMutation({
    mutationFn: () => api.publicStore.promoPreview(promo.trim(), variant!.price_cents),
    onSuccess: (r) => setDiscount(r.discount_cents),
    onError: () => setDiscount(0),
  });
  const net = Math.max(0, (variant?.price_cents ?? 0) - discount);
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const buy = useMutation({
    mutationFn: async () => {
      const token = card.enabled && net > 0 ? await card.tokenize() : undefined;
      return api.publicStore.buy({ variant_id: variant!.id, quantity: 1, email, first_name: first, last_name: last, gift_card_code: giftCode.trim() || undefined, promo_code: promo.trim() || undefined, method: card.enabled && net > 0 ? "card" : undefined, token, captcha_token: captcha || undefined });
    },
  });

  if (buy.isSuccess) return <PublicShell><PublicSuccess title="Order placed!" note={`Thanks — your ${selected?.name} is on the way. Total ${money(buy.data.total_cents)}.`} /></PublicShell>;
  const list = products.data ?? [];

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Chonk Cat Shop</h1>
      <p className="mt-2 text-muted-foreground">Treat yourself — every purchase feeds a hungry cat.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {list.map((p) => {
          const v = p.variants?.[0];
          return (
            <div key={p.id} className="flex flex-col rounded-xl border p-4">
              <div className="flex h-24 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ShoppingBag className="h-8 w-8" /></div>
              <p className="mt-3 text-sm font-semibold">{p.name}</p>
              <p className="text-sm text-muted-foreground">{v ? money(v.price_cents) : "—"}</p>
              <Button size="sm" variant={selected?.id === p.id ? "default" : "outline"} className="mt-3" disabled={!v} onClick={() => setSelected(p)}>
                {selected?.id === p.id ? "Selected" : "Buy"}
              </Button>
            </div>
          );
        })}
        {list.length === 0 && <p className="text-sm text-muted-foreground">No products available.</p>}
      </div>

      {selected && variant && (
        <div className="mt-6 space-y-4 border-t pt-6">
          <p className="text-sm">Checkout — <span className="font-medium">{selected.name}</span> · {money(variant.price_cents)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
            <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
          </div>
          <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><Label>Gift card code (optional)</Label><Input value={giftCode} onChange={(e) => setGiftCode(e.target.value.toUpperCase())} placeholder="CHONK-XXXX-XXXX-XXXX" className="font-mono" /></div>
          <div>
            <Label>Promo code (optional)</Label>
            <div className="flex gap-2">
              <Input value={promo} onChange={(e) => { setPromo(e.target.value.toUpperCase()); setDiscount(0); }} placeholder="TREATS20" className="font-mono" />
              <Button variant="outline" disabled={!promo.trim() || applyPromo.isPending} onClick={() => applyPromo.mutate()}>Apply</Button>
            </div>
            {applyPromo.isError && <p className="mt-1 text-xs text-destructive">{applyPromo.error instanceof Error ? applyPromo.error.message : "Invalid code"}</p>}
            {discount > 0 && <p className="mt-1 text-xs text-emerald-600">−{money(discount)} applied</p>}
          </div>
          {net > 0 && <StripeCardField cardRef={card.ref} />}
          <Turnstile onToken={setCaptcha} action="store" />
          {buy.isError && <p className="text-sm text-destructive">{buy.error instanceof Error ? buy.error.message : "Something went wrong."}</p>}
          <Button className="w-full" size="lg" disabled={!email || buy.isPending || (captchaRequired && !captcha)} onClick={() => buy.mutate()}>
            {buy.isPending ? "Placing order…" : `Buy for ${money(net)}`}
          </Button>
          {!card.enabled && <p className="text-center text-xs text-muted-foreground">Secure demo checkout · no real charge</p>}
        </div>
      )}
    </PublicShell>
  );
}
