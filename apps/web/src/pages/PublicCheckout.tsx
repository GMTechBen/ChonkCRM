import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { ShoppingCart, Ticket, Heart, Trash2, CheckCircle2 } from "lucide-react";
import { api, money, type CheckoutResult, type ShippingAddress } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { gaEvent } from "@/lib/ga";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { useStripeCard, StripeCardField, stripeEnabled, usePaymentMode } from "@/components/StripeCard";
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

// A frozen receipt captured at the moment the order is placed — the cart is
// cleared immediately after, so the confirmation renders from this snapshot.
type Confirmation = {
  result: CheckoutResult;
  items: CartLine[];
  shipping?: ShippingAddress;
};

const emptyShipping: ShippingAddress = {
  line1: "",
  line2: "",
  city: "",
  region: "",
  postal_code: "",
  country: "US",
};

export function PublicCheckout() {
  const navigate = useNavigate();
  const { items, subtotalCents, remove, setQty, clear } = useCart();

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [promo, setPromo] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [shipping, setShipping] = useState<ShippingAddress>(emptyShipping);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const paymentMode = usePaymentMode();
  const paid = subtotalCents > 0;
  // A paid order can be taken when Stripe is configured (real card entry) OR the
  // server runs the mock processor (demo: simulated success, no real charge).
  const mockPay = paymentMode === "mock";
  const canPay = stripeEnabled || mockPay;
  const paymentUnavailable = paid && !canPay;

  // Any product line means a physical shipment: collect + require a destination.
  const needsShipping = items.some((l) => l.kind === "product");
  const shippingComplete =
    !needsShipping ||
    (shipping.line1.trim() !== "" &&
      shipping.city.trim() !== "" &&
      shipping.region.trim() !== "" &&
      shipping.postal_code.trim() !== "");

  const setShip = (k: keyof ShippingAddress, v: string) =>
    setShipping((s) => ({ ...s, [k]: v }));

  const checkout = useMutation({
    mutationFn: async () => {
      const token = card.enabled && paid ? await card.tokenize() : undefined;
      const shipPayload: ShippingAddress | undefined = needsShipping
        ? {
            name: [first, last].filter(Boolean).join(" ") || undefined,
            line1: shipping.line1.trim(),
            line2: shipping.line2?.trim() || undefined,
            city: shipping.city.trim(),
            region: shipping.region.trim(),
            postal_code: shipping.postal_code.trim(),
            country: shipping.country?.trim() || "US",
          }
        : undefined;
      const result = await api.publicCheckout({
        email,
        first_name: first || undefined,
        last_name: last || undefined,
        items: items.map(toPayload),
        shipping_address: shipPayload,
        method: paid && canPay ? "card" : undefined,
        token,
        gift_card_code: giftCode.trim() || undefined,
        promo_code: promo.trim() || undefined,
        captcha_token: captcha || undefined,
      });
      // Snapshot the cart + shipping BEFORE clearing so the receipt survives.
      return { result, items: [...items], shipping: shipPayload } as Confirmation;
    },
    onSuccess: (c) => { setConfirmation(c); clear(); },
  });

  if (confirmation) {
    return (
      <PublicShell wide>
        <OrderConfirmation confirmation={confirmation} onContinue={() => navigate("/shop")} />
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
    !shippingComplete ||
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

        {needsShipping && (
          <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <h2 className="text-sm font-semibold">Shipping address</h2>
            <div><Label>Address line 1 *</Label><Input aria-label="Address line 1" value={shipping.line1} onChange={(e) => setShip("line1", e.target.value)} placeholder="123 Main St" /></div>
            <div><Label>Address line 2</Label><Input aria-label="Address line 2" value={shipping.line2 ?? ""} onChange={(e) => setShip("line2", e.target.value)} placeholder="Apt, suite, unit (optional)" /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>City *</Label><Input aria-label="City" value={shipping.city} onChange={(e) => setShip("city", e.target.value)} /></div>
              <div><Label>State / region *</Label><Input aria-label="State or region" value={shipping.region} onChange={(e) => setShip("region", e.target.value)} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Postal code *</Label><Input aria-label="Postal code" value={shipping.postal_code} onChange={(e) => setShip("postal_code", e.target.value)} /></div>
              <div><Label>Country</Label><Input aria-label="Country" value={shipping.country ?? ""} onChange={(e) => setShip("country", e.target.value.toUpperCase())} placeholder="US" /></div>
            </div>
          </div>
        )}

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
            <p className="font-medium">Card payment isn’t connected yet</p>
            <p className="mt-0.5">
              This site can’t take card payments right now, so paid orders can’t be completed here.
              Free items (like free event registrations) still check out normally — remove the paid
              items above to continue, or check back once online payment is enabled.
            </p>
          </div>
        )}

        <Turnstile onToken={setCaptcha} action="checkout" />
        {checkout.isError && <p className="text-sm text-destructive">{friendlyError(checkout.error)}</p>}

        <Button className="w-full" size="lg" disabled={blocked} onClick={() => checkout.mutate()}>
          {checkout.isPending ? "Placing order…"
            : paymentUnavailable ? "Card payment unavailable"
            : paid ? `Pay ${money(subtotalCents)}`
            : "Place order"}
        </Button>
        {!paid && <p className="text-center text-xs text-muted-foreground">No payment needed — this order is free.</p>}
        {paid && mockPay && !stripeEnabled && (
          <p className="text-center text-xs text-muted-foreground">Demo checkout · no real charge</p>
        )}
      </div>
    </PublicShell>
  );
}

// OrderConfirmation is the post-checkout receipt. It renders entirely from the
// snapshot taken before the cart was cleared: order number, purchased items, the
// server-confirmed total, the shipping destination, and any waitlisted events.
function OrderConfirmation({
  confirmation,
  onContinue,
}: {
  confirmation: Confirmation;
  onContinue: () => void;
}) {
  const { result, items, shipping } = confirmation;
  const waitlisted = (result.registrations ?? []).filter((r) => r.status === "waitlisted");

  // GA4 purchase conversion — PII-free: value, item count, order id only.
  useEffect(() => {
    gaEvent("purchase", { value: result.total_cents / 100, items: items.length, transaction_id: result.order_id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <CheckCircle2 className="h-12 w-12 text-emerald-500" />
        <h1 className="text-2xl font-semibold tracking-tight">Order confirmed</h1>
        <p className="text-sm text-muted-foreground">
          Thank you. A receipt is on its way to your email.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Order number <span className="font-mono font-medium text-foreground">{result.order_id}</span>
        </p>
      </div>

      {/* Purchased items */}
      <div className="rounded-xl border">
        {items.map((l) => {
          const Icon = lineIcon(l);
          const cents = lineCents(l);
          return (
            <div key={l.uid} className="flex items-start gap-3 border-b px-4 py-3 last:border-b-0">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{lineTitle(l)}</p>
                {l.kind === "product" && (
                  <p className="text-xs text-muted-foreground">Qty {l.quantity} × {money(l.unitCents)}</p>
                )}
                {l.kind === "event_registration" && l.attendeeLabel && (
                  <p className="truncate text-xs text-muted-foreground">{l.attendeeLabel}</p>
                )}
              </div>
              <span className="text-sm font-medium tabular-nums">
                {cents > 0 ? money(cents) : "Free"}
              </span>
            </div>
          );
        })}
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="font-medium">Total paid</span>
          <span className="font-semibold tabular-nums">{money(result.total_cents)}</span>
        </div>
      </div>

      {/* Shipping destination */}
      {shipping && (
        <div className="mt-4 rounded-xl border p-4">
          <h2 className="text-sm font-semibold">Shipping to</h2>
          <address className="mt-1 text-sm not-italic text-muted-foreground">
            {shipping.name && <div>{shipping.name}</div>}
            <div>{shipping.line1}</div>
            {shipping.line2 && <div>{shipping.line2}</div>}
            <div>
              {shipping.city}, {shipping.region} {shipping.postal_code}
            </div>
            {shipping.country && <div>{shipping.country}</div>}
          </address>
        </div>
      )}

      {/* Waitlisted events */}
      {waitlisted.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          {waitlisted.length === 1 ? "One event was full" : `${waitlisted.length} events were full`} — you’ve been added to the waitlist and we’ll email you if a spot opens.
        </div>
      )}

      <div className="mt-6 flex justify-center">
        <Button onClick={onContinue}>Continue shopping</Button>
      </div>
    </div>
  );
}
