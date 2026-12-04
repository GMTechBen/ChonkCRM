import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { ShoppingCart, Ticket, Heart, Trash2 } from "lucide-react";
import { api, money, type CheckoutResult } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { useStripeCard, StripeCardField, stripeEnabled } from "@/components/StripeCard";
import { useCart, lineCents, toPayload, type CartLine } from "@/lib/cart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Friendly messages for the documented error codes from POST /public/checkout.
function friendlyError(err: unknown): string {
  const status = (err as { status?: number })?.status;
  const msg = err instanceof Error ? err.message : "";
  if (status === 400) return msg || "We couldn’t verify you’re human. Please retry the challenge.";
  if (status === 402) return msg || "Your payment couldn’t be processed. Please check your card details and try again.";
  if (status === 422) return msg || "Something in your cart is no longer available (sold out, full, or an invalid code). Please review and try again.";
  return msg || "Something went wrong. Please try again.";
}

const lineIcon = (l: CartLine) =>
  l.kind === "product" ? ShoppingCart : l.kind === "event_registration" ? Ticket : Heart;
const lineTitle = (l: CartLine) =>
  l.kind === "product" ? l.name : l.kind === "event_registration" ? l.title : l.label;

export function PublicCheckout() {
  const navigate = useNavigate();
  const { items, subtotalCents, remove, setQty, clear } = useCart();

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [promo, setPromo] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [result, setResult] = useState<CheckoutResult | null>(null);

  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const paid = subtotalCents > 0;
  // Paid carts need online payment; block if Stripe isn't configured.
  const paymentUnavailable = paid && !stripeEnabled;

  const checkout = useMutation({
    mutationFn: async () => {
      const token = card.enabled && paid ? await card.tokenize() : undefined;
      return api.publicCheckout({
        email,
        first_name: first || undefined,
        last_name: last || undefined,
        items: items.map(toPayload),
        method: card.enabled && paid ? "card" : undefined,
        token,
        gift_card_code: giftCode.trim() || undefined,
        promo_code: promo.trim() || undefined,
        captcha_token: captcha || undefined,
      });
    },
    onSuccess: (r) => { setResult(r); clear(); },
  });

  if (result) {
    const waitlisted = (result.registrations ?? []).filter((r) => r.status === "waitlisted");
    return (
      <PublicShell wide>
        <PublicSuccess
          title="Order confirmed!"
          note={`Thank you. Your order total was ${money(result.total_cents)}. A receipt is on its way to your email.`}
        />
        {waitlisted.length > 0 && (
          <div className="mx-auto mt-2 max-w-sm rounded-lg border border-amber-300 bg-amber-50 p-3 text-center text-sm text-amber-800">
            {waitlisted.length === 1 ? "One event was full" : `${waitlisted.length} events were full`} — you’ve been added to the waitlist and we’ll email you if a spot opens.
          </div>
        )}
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="outline" onClick={() => navigate("/shop")}>Keep shopping</Button>
          <Button onClick={() => navigate("/e")}>Browse events</Button>
        </div>
      </PublicShell>
    );
  }

  if (items.length === 0) {
    return (
      <PublicShell wide>
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <ShoppingCart className="h-10 w-10 text-muted-foreground/50" />
          <h1 className="text-xl font-semibold">Your cart is empty</h1>
          <p className="text-sm text-muted-foreground">Add something from the shop or events to check out.</p>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" onClick={() => navigate("/shop")}>Shop</Button>
            <Button onClick={() => navigate("/e")}>Events</Button>
          </div>
        </div>
      </PublicShell>
    );
  }

  const blocked =
    !email ||
    checkout.isPending ||
    paymentUnavailable ||
    (captchaRequired && !captcha);

  return (
    <PublicShell wide>
      <Link to="/shop" className="text-xs text-muted-foreground hover:underline">← Continue shopping</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Checkout</h1>

      {/* Order summary */}
      <div className="mt-5 rounded-xl border">
        {items.map((l) => {
          const Icon = lineIcon(l);
          return (
            <div key={l.uid} className="flex items-start gap-3 border-b px-4 py-3 last:border-b-0">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{lineTitle(l)}</p>
                {l.kind === "event_registration" && l.attendeeLabel && (
                  <p className="truncate text-xs text-muted-foreground">{l.attendeeLabel}</p>
                )}
                {l.kind === "product" && (
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <label className="flex items-center gap-1">
                      Qty
                      <Input
                        type="number" min={1} value={l.quantity}
                        onChange={(e) => setQty(l.uid, Number(e.target.value))}
                        className="h-7 w-14"
                      />
                    </label>
                    <span>× {money(l.unitCents)}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="text-sm font-medium tabular-nums">
                  {lineCents(l) > 0 ? money(lineCents(l)) : "Free"}
                </span>
                <button
                  type="button" aria-label="Remove item"
                  onClick={() => remove(l.uid)}
                  className="text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-semibold tabular-nums">{money(subtotalCents)}</span>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        Final pricing (incl. any discounts) is confirmed by our server when you place the order.
      </p>

      {/* Guest details */}
      <div className="mt-6 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Gift card code (optional)</Label>
            <Input value={giftCode} onChange={(e) => setGiftCode(e.target.value.toUpperCase())} placeholder="CHONK-XXXX-XXXX-XXXX" className="font-mono" />
          </div>
          <div>
            <Label>Promo code (optional)</Label>
            <Input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder="TREATS20" className="font-mono" />
          </div>
        </div>

        {paid && stripeEnabled && <StripeCardField cardRef={card.ref} />}
        {paymentUnavailable && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
            Online payment is currently unavailable, so paid orders can’t be completed right now. Please try again later or contact us.
          </div>
        )}

        <Turnstile onToken={setCaptcha} action="checkout" />
        {checkout.isError && <p className="text-sm text-destructive">{friendlyError(checkout.error)}</p>}

        <Button className="w-full" size="lg" disabled={blocked} onClick={() => checkout.mutate()}>
          {checkout.isPending ? "Placing order…" : paid ? `Pay ${money(subtotalCents)}` : "Place order"}
        </Button>
        {!paid && <p className="text-center text-xs text-muted-foreground">No payment needed — this order is free.</p>}
        {paid && !stripeEnabled && (
          <p className="text-center text-xs text-muted-foreground">Secure demo checkout · no real charge</p>
        )}
      </div>
    </PublicShell>
  );
}
