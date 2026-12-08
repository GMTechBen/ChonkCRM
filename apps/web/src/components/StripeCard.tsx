import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Gated Stripe card entry. Active only when VITE_STRIPE_PUBLISHABLE_KEY is set;
// otherwise it renders nothing and tokenize() returns undefined, so the existing
// manual/mock-processor flow is completely unaffected. Loads Stripe.js from the CDN
// on demand (no bundled dependency).

const PK = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;
export const stripeEnabled = !!PK;

// Payment processor the server is running ("stripe" | "mock" | "manual"). When
// "mock", paid orders complete via a simulated processor (no real charge), so the
// checkout can accept them without a Stripe publishable key. Memoized so repeated
// hook uses share a single /public/config request.
let paymentModePromise: Promise<string> | null = null;
function loadPaymentMode(): Promise<string> {
  if (!paymentModePromise) {
    paymentModePromise = api.publicConfig().then((c) => c.payment_mode || "manual").catch(() => "manual");
  }
  return paymentModePromise;
}

export function usePaymentMode(): string {
  const [mode, setMode] = useState("manual");
  useEffect(() => { loadPaymentMode().then(setMode); }, []);
  return mode;
}

declare global {
  interface Window { Stripe?: (pk: string) => any }
}

let stripePromise: Promise<any> | null = null;
function getStripe(): Promise<any> {
  if (!PK) return Promise.resolve(null);
  if (window.Stripe) return Promise.resolve(window.Stripe(PK));
  if (!stripePromise) {
    stripePromise = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "https://js.stripe.com/v3";
      s.async = true;
      s.onload = () => resolve(window.Stripe ? window.Stripe(PK) : null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }
  return stripePromise;
}

// useStripeCard mounts a Card Element and returns tokenize() → PaymentMethod id.
export function useStripeCard() {
  const ref = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<any>(null);
  const cardRef = useRef<any>(null);

  useEffect(() => {
    if (!stripeEnabled) return;
    let alive = true;
    getStripe().then((s) => {
      if (!alive || !s) return;
      stripeRef.current = s;
      // The field often mounts after a data load, so poll until its div exists.
      const tryMount = () => {
        if (!alive || cardRef.current) return;
        if (ref.current) {
          const card = s.elements().create("card");
          card.mount(ref.current);
          cardRef.current = card;
        } else {
          setTimeout(tryMount, 150);
        }
      };
      tryMount();
    });
    return () => { alive = false; try { cardRef.current?.unmount(); } catch { /* noop */ } };
  }, []);

  // Returns a Stripe PaymentMethod id, or undefined when Stripe is disabled.
  const tokenize = async (): Promise<string | undefined> => {
    if (!stripeEnabled) return undefined;
    const s = stripeRef.current;
    const card = cardRef.current;
    if (!s || !card) throw new Error("Card field isn’t ready yet");
    const res = await s.createPaymentMethod({ type: "card", card });
    if (res.error || !res.paymentMethod) throw new Error(res.error?.message || "Card error");
    return res.paymentMethod.id as string;
  };

  return { ref, tokenize, enabled: stripeEnabled };
}

// StripeCardField renders the card input (nothing when Stripe is disabled).
export function StripeCardField({ cardRef }: { cardRef: React.RefObject<HTMLDivElement | null> }) {
  if (!stripeEnabled) return null;
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium">Card details</div>
      <div ref={cardRef} className="rounded-md border border-input bg-background px-3 py-3" />
    </div>
  );
}
