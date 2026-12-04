import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Portal Stripe card entry. The publishable key is resolved at runtime from
// GET /public/config (stripe_publishable_key), falling back to the build-time
// VITE_STRIPE_PUBLISHABLE_KEY. When no key is configured the field renders
// nothing and tokenize() returns undefined, so free registrations work unchanged
// and paid ones are gated by the caller. Stripe.js is loaded from the CDN on
// demand (no bundled dependency).

const ENV_PK = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;

// Resolve the publishable key once: config endpoint first, env var as fallback.
let keyPromise: Promise<string> | null = null;
function resolvePublishableKey(): Promise<string> {
  if (!keyPromise) {
    keyPromise = api
      .publicConfig()
      .then((c) => c.stripe_publishable_key || ENV_PK || "")
      .catch(() => ENV_PK || "");
  }
  return keyPromise;
}

declare global {
  interface Window { Stripe?: (pk: string) => any }
}

let stripePromise: Promise<any> | null = null;
function getStripe(pk: string): Promise<any> {
  if (!pk) return Promise.resolve(null);
  if (window.Stripe) return Promise.resolve(window.Stripe(pk));
  if (!stripePromise) {
    stripePromise = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "https://js.stripe.com/v3";
      s.async = true;
      s.onload = () => resolve(window.Stripe ? window.Stripe(pk) : null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }
  return stripePromise;
}

// useStripeCard mounts a Card Element and returns tokenize() → PaymentMethod id.
// `enabled` becomes true only once a non-empty publishable key is resolved.
// `ready` indicates whether the resolution round-trip has completed (so callers
// can distinguish "still loading" from "definitely not available").
export function useStripeCard() {
  const ref = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<any>(null);
  const cardRef = useRef<any>(null);
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    resolvePublishableKey().then((pk) => {
      if (!alive) return;
      if (!pk) { setReady(true); return; }
      getStripe(pk).then((s) => {
        if (!alive) { setReady(true); return; }
        if (!s) { setReady(true); return; }
        stripeRef.current = s;
        setEnabled(true);
        setReady(true);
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
    });
    return () => { alive = false; try { cardRef.current?.unmount(); } catch { /* noop */ } };
  }, []);

  // Returns a Stripe PaymentMethod id, or undefined when Stripe is disabled.
  const tokenize = async (): Promise<string | undefined> => {
    const s = stripeRef.current;
    const card = cardRef.current;
    if (!s || !card) return undefined;
    const res = await s.createPaymentMethod({ type: "card", card });
    if (res.error || !res.paymentMethod) throw new Error(res.error?.message || "Card error");
    return res.paymentMethod.id as string;
  };

  return { ref, tokenize, enabled, ready };
}

// StripeCardField renders the card input. Pass `show={false}` to keep the mount
// point alive (hidden) while still allowing the element to attach.
export function StripeCardField({ cardRef, show = true }: { cardRef: React.RefObject<HTMLDivElement | null>; show?: boolean }) {
  if (!show) return null;
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium text-slate-700">Card details</div>
      <div ref={cardRef} className="rounded-md border border-slate-300 bg-white px-3 py-3" />
    </div>
  );
}
