import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ShoppingBag, Minus, Plus, Check } from "lucide-react";
import { api, money, type Product, type ProductVariant } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { useCart } from "@/lib/cart";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PublicStore() {
  const products = useQuery({ queryKey: ["public-products"], queryFn: api.publicStore.products, retry: false });
  const list = products.data ?? [];

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Chonk Cat Shop</h1>
      <p className="mt-2 text-muted-foreground">Treat yourself — every purchase feeds a hungry cat.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {list.map((p) => <ProductCard key={p.id} product={p} />)}
        {list.length === 0 && <p className="text-sm text-muted-foreground">No products available.</p>}
      </div>
    </PublicShell>
  );
}

function ProductCard({ product }: { product: Product }) {
  const { add } = useCart();
  const navigate = useNavigate();
  const variants = product.variants ?? [];
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const variant: ProductVariant | undefined = variants.find((v) => v.id === variantId) ?? variants[0];

  // on_hand of 0 means out of stock; negative/absent treated as unlimited.
  const soldOut = !!variant && variant.on_hand === 0;
  const maxQty = variant && variant.on_hand > 0 ? variant.on_hand : undefined;

  const addLine = () => {
    if (!variant) return;
    add({
      kind: "product",
      variant_id: variant.id,
      quantity: qty,
      name: variants.length > 1 ? `${product.name} — ${variant.name}` : product.name,
      unitCents: variant.price_cents,
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  };

  const buyNow = () => { addLine(); navigate("/checkout"); };

  return (
    <div className="flex flex-col rounded-xl border p-4">
      <div className="flex h-24 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <ShoppingBag className="h-8 w-8" />
      </div>
      <p className="mt-3 text-sm font-semibold">{product.name}</p>
      {product.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{product.description}</p>}

      {variants.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {variants.map((v) => (
            <button
              key={v.id} type="button" onClick={() => setVariantId(v.id)}
              className={cn(
                "rounded-md border px-2 py-1 text-xs transition-colors",
                v.id === variantId ? "border-primary bg-primary/5" : "hover:bg-accent",
                v.on_hand === 0 && "opacity-50",
              )}
            >
              {v.name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{variant ? money(variant.price_cents) : "—"}</p>
        {soldOut
          ? <span className="text-xs font-medium text-destructive">Sold out</span>
          : maxQty !== undefined && maxQty <= 5
            ? <span className="text-xs text-amber-600">Only {maxQty} left</span>
            : null}
      </div>

      {!soldOut && variant && (
        <div className="mt-3 flex items-center gap-1.5">
          <button
            type="button" aria-label="Decrease quantity"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded border text-muted-foreground hover:bg-muted"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-7 text-center text-sm tabular-nums">{qty}</span>
          <button
            type="button" aria-label="Increase quantity"
            onClick={() => setQty((q) => (maxQty !== undefined ? Math.min(maxQty, q + 1) : q + 1))}
            disabled={maxQty !== undefined && qty >= maxQty}
            className="inline-flex h-7 w-7 items-center justify-center rounded border text-muted-foreground hover:bg-muted disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" className="flex-1" disabled={!variant || soldOut} onClick={addLine}>
          {added ? <><Check className="mr-1 h-4 w-4" /> Added</> : "Add to cart"}
        </Button>
        <Button size="sm" variant="outline" disabled={!variant || soldOut} onClick={buyNow}>
          Buy now
        </Button>
      </div>
    </div>
  );
}
