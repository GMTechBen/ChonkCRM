import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { CheckoutItem } from "@/lib/api";

// Unified public cart. Each line carries BOTH the server checkout payload (so we
// can POST /public/checkout verbatim) AND display fields for the drawer/summary.
// Persisted to localStorage so a browse → cart → checkout flow survives reloads.

export type ProductLine = {
  uid: string;
  kind: "product";
  variant_id: string;
  quantity: number;
  name: string;
  unitCents: number;
};

export type EventLine = {
  uid: string;
  kind: "event_registration";
  event_id: string;
  occurrence_id?: string;
  price_id?: string;
  answers?: Record<string, unknown>;
  title: string;
  feeCents: number;
  attendeeLabel?: string;
};

export type DonationLine = {
  uid: string;
  kind: "donation";
  amount_cents: number;
  fund_id?: string;
  label: string;
};

export type CartLine = ProductLine | EventLine | DonationLine;

// A line to add, with uid optional (generated if omitted). Distributes over the
// union so each member keeps its own discriminant/fields.
type NewLine =
  | (Omit<ProductLine, "uid"> & { uid?: string })
  | (Omit<EventLine, "uid"> & { uid?: string })
  | (Omit<DonationLine, "uid"> & { uid?: string });

type CartCtx = {
  items: CartLine[];
  add: (line: NewLine) => void;
  remove: (uid: string) => void;
  setQty: (uid: string, n: number) => void;
  clear: () => void;
  count: number;
  subtotalCents: number;
};

const STORAGE_KEY = "chonk_cart";
const Ctx = createContext<CartCtx | null>(null);

const newUid = () =>
  (typeof crypto !== "undefined" && "randomUUID" in crypto)
    ? crypto.randomUUID()
    : `uid_${Date.now()}_${Math.random().toString(36).slice(2)}`;

function load(): CartLine[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// The per-line cents contribution used for count/subtotal and the summary.
export function lineCents(l: CartLine): number {
  if (l.kind === "product") return l.unitCents * l.quantity;
  if (l.kind === "event_registration") return l.feeCents;
  return l.amount_cents;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartLine[]>(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore quota/availability errors */
    }
  }, [items]);

  const add = useCallback((line: NewLine) => {
    setItems((prev) => {
      // Collapse identical product variants into one line (bump quantity).
      if (line.kind === "product") {
        const existing = prev.find(
          (p) => p.kind === "product" && p.variant_id === line.variant_id,
        ) as ProductLine | undefined;
        if (existing) {
          const addQty = line.quantity;
          return prev.map((p) =>
            p.kind === "product" && p.uid === existing.uid
              ? { ...p, quantity: p.quantity + addQty }
              : p,
          );
        }
      }
      return [...prev, { ...line, uid: line.uid ?? newUid() } as CartLine];
    });
  }, []);

  const remove = useCallback((uid: string) => {
    setItems((prev) => prev.filter((p) => p.uid !== uid));
  }, []);

  const setQty = useCallback((uid: string, n: number) => {
    setItems((prev) =>
      prev.flatMap((p) => {
        if (p.uid !== uid || p.kind !== "product") return [p];
        const q = Math.max(0, Math.floor(n));
        return q <= 0 ? [] : [{ ...p, quantity: q }];
      }),
    );
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const count = useMemo(
    () => items.reduce((n, l) => n + (l.kind === "product" ? l.quantity : 1), 0),
    [items],
  );
  const subtotalCents = useMemo(
    () => items.reduce((sum, l) => sum + lineCents(l), 0),
    [items],
  );

  const value = useMemo(
    () => ({ items, add, remove, setQty, clear, count, subtotalCents }),
    [items, add, remove, setQty, clear, count, subtotalCents],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart must be used within <CartProvider>");
  return ctx;
}

// Map a cart line to the /public/checkout item payload (identifiers only; the
// server re-prices products & events — client amounts are ignored except donations).
export function toPayload(l: CartLine): CheckoutItem {
  if (l.kind === "product") {
    return { kind: "product", variant_id: l.variant_id, quantity: l.quantity };
  }
  if (l.kind === "event_registration") {
    return {
      kind: "event_registration",
      event_id: l.event_id,
      occurrence_id: l.occurrence_id,
      price_id: l.price_id,
      answers: l.answers,
    };
  }
  return { kind: "donation", amount_cents: l.amount_cents, fund_id: l.fund_id };
}
