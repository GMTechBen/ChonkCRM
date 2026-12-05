import { useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Minus, Plus, Check } from "lucide-react";
import { api, money, type ProductVariant } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { ImageGallery } from "@/components/ImageGallery";
import { useCart } from "@/lib/cart";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);

export function PublicProduct() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const product = useQuery({ queryKey: ["public-product", slug], queryFn: () => api.publicStore.product(slug), retry: false });

  const variants = useMemo(() => product.data?.variants ?? [], [product.data]);
  // Default to the first in-stock variant (fall back to the first variant).
  const defaultVariantId = useMemo(
    () => (variants.find((v) => v.on_hand !== 0) ?? variants[0])?.id ?? "",
    [variants],
  );
  const [variantId, setVariantId] = useState("");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  if (product.isLoading) return <PublicShell><p className="text-center text-muted-foreground">Loading…</p></PublicShell>;
  if (product.isError || !product.data) return <PublicShell><p className="text-center text-muted-foreground">This product isn’t available.</p></PublicShell>;
  const p = product.data;

  const variant: ProductVariant | undefined = variants.find((v) => v.id === (variantId || defaultVariantId)) ?? variants[0];

  // on_hand of 0 means out of stock; negative/absent treated as unlimited.
  const soldOut = !!variant && variant.on_hand === 0;
  const maxQty = variant && variant.on_hand > 0 ? variant.on_hand : undefined;

  const gallery = (p.images && p.images.length ? p.images : p.image_url ? [p.image_url] : []).map(resolveImg);

  const addLine = () => {
    if (!variant) return;
    add({
      kind: "product",
      variant_id: variant.id,
      quantity: qty,
      name: variants.length > 1 ? `${p.name} — ${variant.name}` : p.name,
      unitCents: variant.price_cents,
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 1800);
  };

  const buyNow = () => { addLine(); navigate("/checkout"); };

  return (
    <PublicShell>
      <Link to="/shop" className="text-xs text-muted-foreground hover:underline">← All products</Link>

      <ImageGallery images={gallery} alt={p.name} className="mt-2" />

      {p.kind && p.kind !== "physical" && (
        <div className="mt-4">
          <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold capitalize text-primary">{p.kind.replace(/_/g, " ")}</span>
        </div>
      )}
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">{p.name}</h1>

      {variant && (
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-2xl font-semibold">{money(variant.price_cents, variant.currency)}</span>
          {variant.compare_at_cents && variant.compare_at_cents > variant.price_cents && (
            <span className="text-base text-muted-foreground line-through">{money(variant.compare_at_cents, variant.currency)}</span>
          )}
        </div>
      )}

      {variants.length > 1 && (
        <div className="mt-5">
          <p className="text-sm font-medium">Options</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {variants.map((v) => (
              <button
                key={v.id} type="button" onClick={() => setVariantId(v.id)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent",
                  v.id === (variantId || defaultVariantId) ? "border-primary bg-primary/5" : "",
                  v.on_hand === 0 && "opacity-50",
                )}
              >
                <span>{v.name}</span>
                <span className="font-medium">{money(v.price_cents, v.currency)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 text-sm">
        {soldOut
          ? <span className="font-medium text-destructive">Sold out</span>
          : maxQty !== undefined && maxQty <= 5
            ? <span className="text-amber-600">Only {maxQty} left</span>
            : <span className="text-muted-foreground">In stock</span>}
      </div>

      {!soldOut && variant && (
        <div className="mt-4 flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Quantity</span>
          <button
            type="button" aria-label="Decrease quantity"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded border text-muted-foreground hover:bg-muted"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="w-8 text-center text-sm tabular-nums">{qty}</span>
          <button
            type="button" aria-label="Increase quantity"
            onClick={() => setQty((q) => (maxQty !== undefined ? Math.min(maxQty, q + 1) : q + 1))}
            disabled={maxQty !== undefined && qty >= maxQty}
            className="inline-flex h-8 w-8 items-center justify-center rounded border text-muted-foreground hover:bg-muted disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="mt-5 flex gap-2">
        <Button className="flex-1" size="lg" disabled={!variant || soldOut} onClick={addLine}>
          {soldOut ? "Sold out"
            : added ? <><Check className="mr-1 h-4 w-4" /> Added to cart</>
            : "Add to cart"}
        </Button>
        <Button variant="outline" size="lg" disabled={!variant || soldOut} onClick={buyNow}>
          Buy now
        </Button>
      </div>
      {added && (
        <Button variant="link" className="mt-2 px-0" onClick={() => navigate("/checkout")}>
          Go to checkout
        </Button>
      )}

      {p.description && (
        <div className="mt-8 border-t pt-6">
          <h2 className="text-sm font-semibold">Details</h2>
          <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-foreground/90">{p.description}</p>
        </div>
      )}
    </PublicShell>
  );
}
