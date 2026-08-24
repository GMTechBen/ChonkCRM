import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { Plus, Package, Layers, Boxes, AlertTriangle } from "lucide-react";
import { api, money, type Product } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { BarMini } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

export function Store() {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ["products"], queryFn: api.commerce.products });
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api.commerce.createProduct({ slug, name }),
    onSuccess: () => { setSlug(""); setName(""); setOpen(false); qc.invalidateQueries({ queryKey: ["products"] }); toast.success("Product created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const viz = useMemo(() => {
    const rows = products.data ?? [];
    let variants = 0, stock = 0, low = 0;
    const stockByProduct: { name: string; stock: number }[] = [];
    for (const p of rows) {
      const vs = p.variants ?? [];
      variants += vs.length;
      const s = vs.reduce((a, v) => a + v.on_hand, 0);
      stock += s;
      if (vs.some((v) => v.on_hand < 5)) low += 1;
      if (vs.length) stockByProduct.push({ name: p.name, stock: s });
    }
    return { products: rows.length, variants, stock, low, stockByProduct: stockByProduct.slice(0, 8) };
  }, [products.data]);

  return (
    <Layout>
      <PageHeader title="Store" description="Products & merchandise"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="h-4 w-4" /> New product</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New product</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Trail Water Bottle" /></div>
                <div className="space-y-1.5"><Label>Slug</Label><Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="water-bottle" /></div>
              </div>
              <DialogFooter><Button disabled={!slug || !name || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        } />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        <KpiTile label="Products" value={String(viz.products)} icon={Package} />
        <KpiTile label="Variants" value={String(viz.variants)} icon={Layers} accent="text-blue-600" />
        <KpiTile label="Units in stock" value={viz.stock.toLocaleString()} icon={Boxes} accent="text-emerald-600" />
        <KpiTile label="Low stock" value={String(viz.low)} sub="products < 5 units" icon={AlertTriangle} accent="text-amber-600" />
      </div>
      {viz.stockByProduct.length > 0 && (
        <Card className="mb-6">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Inventory by product</CardTitle></CardHeader>
          <CardContent><BarMini height={180} horizontal xKey="name" yKey="stock" data={viz.stockByProduct} /></CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.data?.map((p) => <ProductCard key={p.id} product={p} onChanged={() => qc.invalidateQueries({ queryKey: ["products"] })} />)}
        {products.data && products.data.length === 0 && <p className="text-sm text-muted-foreground">No products yet.</p>}
      </div>
    </Layout>
  );
}

function ProductCard({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const [vname, setVname] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const addVariant = useMutation({
    mutationFn: () => api.commerce.addVariant(product.id, { name: vname, price_cents: Math.round(parseFloat(price || "0") * 100), on_hand: parseInt(stock || "0", 10) }),
    onSuccess: () => { setVname(""); setPrice(""); setStock(""); onChanged(); toast.success("Variant added"); },
  });
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">{product.name}</CardTitle>
        <span className="text-xs text-muted-foreground">/{product.slug}</span>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {product.variants?.length ? product.variants.map((v) => (
            <li key={v.id} className="flex justify-between">
              <span>{v.name || "Default"}</span>
              <span className="text-muted-foreground">{money(v.price_cents)} · {v.on_hand} in stock</span>
            </li>
          )) : <li className="text-muted-foreground">No variants</li>}
        </ul>
        <div className="mt-3 flex gap-1">
          <Input className="h-8 w-20" value={vname} onChange={(e) => setVname(e.target.value)} placeholder="Variant" />
          <Input className="h-8 w-16" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" />
          <Input className="h-8 w-14" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="qty" />
          <Button size="sm" disabled={!price || addVariant.isPending} onClick={() => addVariant.mutate()}>Add</Button>
        </div>
      </CardContent>
    </Card>
  );
}
