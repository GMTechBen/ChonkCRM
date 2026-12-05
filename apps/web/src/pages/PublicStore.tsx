import { useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ShoppingBag, Minus, Plus, Check, Search, X } from "lucide-react";
import { api, money, type Product, type ProductVariant } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { useCart } from "@/lib/cart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);

const KIND_LABELS: Record<string, string> = { physical: "Physical", digital: "Digital", ticket: "Tickets" };
const titleCase = (s: string) =>
  s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const kindLabel = (k: string) => KIND_LABELS[k] ?? titleCase(k);

// Lowest price among active (in-stock or untracked) variants; falls back to the
// lowest price overall so sorting is stable even for fully sold-out products.
const lowestPrice = (p: Product): number => {
  const variants = p.variants ?? [];
  if (variants.length === 0) return Infinity;
  const active = variants.filter((v) => v.on_hand !== 0);
  const pool = active.length > 0 ? active : variants;
  return Math.min(...pool.map((v) => v.price_cents));
};

// In stock unless every variant is explicitly out (on_hand === 0). Negative/absent
// on_hand is treated as untracked = in stock, matching ProductCard's logic.
const inStock = (p: Product): boolean => {
  const variants = p.variants ?? [];
  if (variants.length === 0) return true;
  return variants.some((v) => v.on_hand !== 0);
};

type SortKey = "featured" | "price_asc" | "price_desc" | "name";

export function PublicStore() {
  const products = useQuery({ queryKey: ["public-products"], queryFn: api.publicStore.products, retry: false });
  const list = products.data ?? [];

  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<SortKey>("featured");
  const [stockOnly, setStockOnly] = useState(false);

  const kinds = useMemo(
    () => Array.from(new Set(list.map((p) => p.kind).filter(Boolean))),
    [list],
  );

  const hasFilters = !!(q || kind || stockOnly || sort !== "featured");
  const clearFilters = () => { setQ(""); setKind(""); setSort("featured"); setStockOnly(false); };

  const filtered = useMemo(() => {
    let out = list;
    if (q) {
      const s = q.toLowerCase();
      out = out.filter(
        (p) => p.name.toLowerCase().includes(s) || (p.description ?? "").toLowerCase().includes(s),
      );
    }
    if (kind) out = out.filter((p) => p.kind === kind);
    if (stockOnly) out = out.filter(inStock);

    if (sort === "name") out = [...out].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "price_asc") out = [...out].sort((a, b) => lowestPrice(a) - lowestPrice(b));
    else if (sort === "price_desc") out = [...out].sort((a, b) => lowestPrice(b) - lowestPrice(a));
    return out;
  }, [list, q, kind, stockOnly, sort]);

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Chonk Cat Shop</h1>
      <p className="mt-2 text-muted-foreground">Treat yourself — every purchase feeds a hungry cat.</p>

      {/* Filter bar */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="pl-8" />
        </div>
        {kinds.length > 1 && (
          <Select value={kind || "all"} onValueChange={(v) => setKind(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[150px]"><SelectValue placeholder="All types" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {kinds.map((k) => <SelectItem key={k} value={k}>{kindLabel(k)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="featured">Featured</SelectItem>
            <SelectItem value="price_asc">Price: Low → High</SelectItem>
            <SelectItem value="price_desc">Price: High → Low</SelectItem>
            <SelectItem value="name">Name: A → Z</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant={stockOnly ? "secondary" : "outline"}
          size="sm"
          aria-pressed={stockOnly}
          onClick={() => setStockOnly((s) => !s)}
        >
          {stockOnly && <Check className="mr-1.5 h-4 w-4" />} In stock
        </Button>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X className="mr-1 h-3.5 w-3.5" /> Clear filters
          </Button>
        )}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {filtered.map((p) => <ProductCard key={p.id} product={p} />)}
        {list.length === 0 && <p className="text-sm text-muted-foreground">No products available.</p>}
        {list.length > 0 && filtered.length === 0 && (
          <div className="col-span-full rounded-xl border bg-background py-16 text-center text-muted-foreground">
            No products match your filters.
            {hasFilters && (
              <div className="mt-3">
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  <X className="mr-1 h-3.5 w-3.5" /> Clear filters
                </Button>
              </div>
            )}
          </div>
        )}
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

  const imgSrc = resolveImg(product.image_url);

  return (
    <div className="flex flex-col rounded-xl border p-4">
      <Link to={`/shop/${product.slug}`} className="group block">
        {imgSrc ? (
          <img src={imgSrc} alt={product.name} className="h-40 w-full rounded-lg object-cover" />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <ShoppingBag className="h-8 w-8" />
          </div>
        )}
        <p className="mt-3 text-sm font-semibold group-hover:underline">{product.name}</p>
      </Link>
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
