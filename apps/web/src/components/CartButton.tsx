import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShoppingCart, Trash2, Minus, Plus, Ticket, Heart } from "lucide-react";
import { money } from "@/lib/api";
import { useCart, lineCents, type CartLine } from "@/lib/cart";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetClose,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Cart indicator + slide-over drawer, mounted in PublicNav. Lists product/event/
// donation lines with remove buttons and product quantity steppers; "Checkout"
// routes to /checkout.
export function CartButton({ className }: { className?: string }) {
  const { items, count, subtotalCents, remove, setQty } = useCart();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={`Cart (${count} item${count === 1 ? "" : "s"})`}
          className={cn(
            "relative inline-flex items-center justify-center rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            className,
          )}
        >
          <ShoppingCart className="h-5 w-5" />
          {count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Your cart</SheetTitle>
        </SheetHeader>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <ShoppingCart className="h-10 w-10 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">Your cart is empty.</p>
            <SheetClose asChild>
              <Button variant="outline" onClick={() => navigate("/shop")}>Browse the shop</Button>
            </SheetClose>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto py-2">
              {items.map((l) => (
                <CartRow key={l.uid} line={l} onRemove={() => remove(l.uid)} onQty={(n) => setQty(l.uid, n)} />
              ))}
            </div>
            <div className="border-t pt-4">
              <div className="mb-3 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-semibold">{money(subtotalCents)}</span>
              </div>
              <SheetClose asChild>
                <Button className="w-full" size="lg" onClick={() => navigate("/checkout")}>
                  Checkout
                </Button>
              </SheetClose>
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                Taxes, discounts &amp; final pricing confirmed at checkout.
              </p>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function CartRow({ line, onRemove, onQty }: { line: CartLine; onRemove: () => void; onQty: (n: number) => void }) {
  return (
    <div className="flex items-start gap-3 border-b px-1 py-3 last:border-b-0">
      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        {line.kind === "product" && <ShoppingCart className="h-4 w-4" />}
        {line.kind === "event_registration" && <Ticket className="h-4 w-4" />}
        {line.kind === "donation" && <Heart className="h-4 w-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {line.kind === "product" ? line.name : line.kind === "event_registration" ? line.title : line.label}
        </p>
        {line.kind === "event_registration" && line.attendeeLabel && (
          <p className="truncate text-xs text-muted-foreground">{line.attendeeLabel}</p>
        )}
        {line.kind === "product" ? (
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button" aria-label="Decrease quantity"
              onClick={() => onQty(line.quantity - 1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded border text-muted-foreground hover:bg-muted"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="w-6 text-center text-sm tabular-nums">{line.quantity}</span>
            <button
              type="button" aria-label="Increase quantity"
              onClick={() => onQty(line.quantity + 1)}
              className="inline-flex h-6 w-6 items-center justify-center rounded border text-muted-foreground hover:bg-muted"
            >
              <Plus className="h-3 w-3" />
            </button>
            <span className="ml-1 text-xs text-muted-foreground">× {money(line.unitCents)}</span>
          </div>
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {lineCents(line) > 0 ? money(lineCents(line)) : "Free"}
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-2">
        <span className="text-sm font-medium tabular-nums">{money(lineCents(line))}</span>
        <button
          type="button" aria-label="Remove item"
          onClick={onRemove}
          className="text-muted-foreground transition-colors hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
