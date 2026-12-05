import { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Package, Layers, Boxes, AlertTriangle, Pencil, Truck } from "lucide-react";
import { api, money, type Product, type ProductVariant, type FulfillmentRow, type PromoCode, type PromoInput } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { ImageGalleryEditor } from "@/components/ImageGalleryEditor";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { BarMini } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

export function Store() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "products";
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
                <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Catnip Fountain" /></div>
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

      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="fulfillment">Fulfillment</TabsTrigger>
          <TabsTrigger value="promos">Promo codes</TabsTrigger>
        </TabsList>
        <TabsContent value="products">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.data?.map((p) => <ProductCard key={p.id} product={p} onChanged={() => qc.invalidateQueries({ queryKey: ["products"] })} />)}
            {products.data && products.data.length === 0 && <p className="text-sm text-muted-foreground">No products yet.</p>}
          </div>
        </TabsContent>
        <TabsContent value="fulfillment"><FulfillmentQueue /></TabsContent>
        <TabsContent value="promos"><PromoCodes /></TabsContent>
      </Tabs>
    </Layout>
  );
}

const fVariant: Record<string, "success" | "warning" | "muted" | "info"> = { delivered: "success", shipped: "info", pending: "warning", cancelled: "muted" };

function FulfillmentQueue() {
  const navigate = useNavigate();
  const [includeDone, setIncludeDone] = useState(false);
  const q = useQuery({ queryKey: ["fulfillment-queue", includeDone], queryFn: () => api.commerce.fulfillmentQueue(includeDone) });
  const cols = useMemo<ColumnDef<FulfillmentRow, unknown>[]>(() => [
    { accessorKey: "contact_name", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.contact_name}</span> },
    { accessorKey: "item_count", header: "Items", cell: ({ row }) => <Badge variant="muted">{row.original.item_count}</Badge> },
    { accessorKey: "total_cents", header: "Total", cell: ({ row }) => <span className="tabular-nums">{money(row.original.total_cents)}</span> },
    { accessorKey: "status", header: "Fulfillment", cell: ({ row }) => <Badge variant={fVariant[row.original.status] ?? "warning"} dot className="capitalize">{row.original.status || "pending"}</Badge> },
    { accessorKey: "created_at", header: "Ordered", cell: ({ row }) => <span className="text-muted-foreground">{new Date(row.original.created_at).toLocaleDateString()}</span> },
  ], []);
  return (
    <DataTable columns={cols} tableKey="fulfillment-queue" data={q.data ?? []} loading={q.isLoading}
      onRowClick={(r) => navigate(`/orders/${r.order_id}`)}
      searchPlaceholder="Search orders…" emptyMessage="Nothing to fulfill — all caught up."
      toolbar={<Button variant="outline" className="ml-auto" onClick={() => setIncludeDone((v) => !v)}><Truck className="h-4 w-4" /> {includeDone ? "Hide" : "Show"} completed</Button>} />
  );
}

function PromoCodes() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["promo-codes"], queryFn: api.commerce.promoCodes });
  const [edit, setEdit] = useState<PromoCode | "new" | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api.commerce.deletePromo(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["promo-codes"] }); toast.success("Deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const cols = useMemo<ColumnDef<PromoCode, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="font-mono font-medium">{row.original.code}</span> },
    { id: "discount", header: "Discount", cell: ({ row }) => <span>{row.original.discount_type === "percent" ? `${row.original.discount_value}%` : money(row.original.discount_value)}</span> },
    { id: "uses", header: "Uses", cell: ({ row }) => <span className="text-muted-foreground">{row.original.used_count}{row.original.max_uses > 0 ? ` / ${row.original.max_uses}` : ""}</span> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"} dot>{row.original.is_active ? "Active" : "Inactive"}</Badge> },
    { id: "actions", header: "", cell: ({ row }) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); del.mutate(row.original.id); }}>Delete</Button> },
  ], [del]);
  return (
    <>
      <DataTable columns={cols} tableKey="promo-codes" data={q.data ?? []} loading={q.isLoading}
        onRowClick={(p) => setEdit(p)} searchPlaceholder="Search codes…" emptyMessage="No promo codes yet."
        toolbar={<Button className="ml-auto" onClick={() => setEdit("new")}><Plus className="h-4 w-4" /> New code</Button>} />
      {edit && <PromoDialog promo={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function PromoDialog({ promo, onClose }: { promo: PromoCode | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(promo?.code ?? "");
  const [description, setDescription] = useState(promo?.description ?? "");
  const [discountType, setDiscountType] = useState(promo?.discount_type ?? "percent");
  const [discountValue, setDiscountValue] = useState(promo ? (promo.discount_type === "amount" ? (promo.discount_value / 100).toString() : String(promo.discount_value)) : "10");
  const [maxUses, setMaxUses] = useState(String(promo?.max_uses ?? 0));
  const [activeTo, setActiveTo] = useState(promo?.active_to ?? "");
  const [isActive, setIsActive] = useState(promo?.is_active ?? true);
  const save = useMutation({
    mutationFn: () => {
      const value = discountType === "amount" ? Math.round(parseFloat(discountValue || "0") * 100) : parseInt(discountValue || "0", 10);
      const body: PromoInput = { code: code.trim(), description: description || undefined, discount_type: discountType, discount_value: value, max_uses: parseInt(maxUses || "0", 10), active_to: activeTo || undefined, is_active: isActive };
      return promo ? api.commerce.updatePromo(promo.id, body) : api.commerce.createPromo(body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["promo-codes"] }); onClose(); toast.success(promo ? "Code updated" : "Code created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{promo ? "Edit promo code" : "New promo code"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Code</Label><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="TREATS20" /></div>
          <div className="space-y-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Spring sale" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Type</Label>
              <Select value={discountType} onValueChange={setDiscountType}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="percent">Percent %</SelectItem><SelectItem value="amount">Amount $</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5"><Label>{discountType === "percent" ? "Percent off" : "Amount off ($)"}</Label><Input type="number" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Max uses (0 = ∞)</Label><Input type="number" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Expires</Label><Input type="date" value={activeTo} onChange={(e) => setActiveTo(e.target.value)} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!code || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : promo ? "Save" : "Create"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const dollars = (s: string) => Math.round(parseFloat(s || "0") * 100);

function VariantRow({ v, onChanged }: { v: ProductVariant; onChanged: () => void }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(v.name || "");
  const [price, setPrice] = useState((v.price_cents / 100).toString());
  const [compare, setCompare] = useState(v.compare_at_cents ? (v.compare_at_cents / 100).toString() : "");
  const [sku, setSku] = useState(v.sku ?? "");
  const [stock, setStock] = useState(String(v.on_hand));
  const save = useMutation({
    mutationFn: () => api.commerce.updateVariant(v.id, {
      name, price_cents: dollars(price), compare_at_cents: compare ? dollars(compare) : undefined,
      sku: sku || undefined, on_hand: parseInt(stock || "0", 10),
    }),
    onSuccess: () => { setEdit(false); onChanged(); toast.success("Variant saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const del = useMutation({
    mutationFn: () => api.commerce.deleteVariant(v.id),
    onSuccess: () => { onChanged(); toast.success("Variant deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const onSale = v.compare_at_cents && v.compare_at_cents > v.price_cents;

  if (edit) {
    return (
      <li className="space-y-1.5 rounded-md border p-2">
        <div className="flex gap-1">
          <Input className="h-8" value={name} onChange={(e) => setName(e.target.value)} placeholder="Variant name" />
          <Input className="h-8 w-16" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" />
        </div>
        <div className="flex gap-1">
          <Input className="h-8 w-20" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price $" />
          <Input className="h-8 w-24" value={compare} onChange={(e) => setCompare(e.target.value)} placeholder="Was $ (sale)" />
          <Input className="h-8 w-14" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="qty" />
        </div>
        <div className="flex gap-1">
          <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button>
          <Button size="sm" variant="ghost" className="ml-auto text-destructive" disabled={del.isPending}
            onClick={() => { if (confirm("Delete this variant?")) del.mutate(); }}>Delete</Button>
        </div>
      </li>
    );
  }
  return (
    <li className="group flex items-center justify-between text-sm">
      <span className="flex items-center gap-1.5">{v.name || "Default"}{onSale && <Badge variant="destructive">Sale</Badge>}
        {v.on_hand <= 0 ? <Badge variant="muted">Out</Badge> : v.on_hand < 5 && <Badge variant="warning">Low</Badge>}</span>
      <span className="flex items-center gap-2 text-muted-foreground">
        {onSale && <span className="text-muted-foreground/60 line-through tabular-nums">{money(v.compare_at_cents!)}</span>}
        <span className="font-medium text-foreground tabular-nums">{money(v.price_cents)}</span>
        <span>· {v.on_hand} in stock</span>
        <button onClick={() => setEdit(true)} className="opacity-0 transition-opacity group-hover:opacity-100"><Pencil className="h-3 w-3" /></button>
      </span>
    </li>
  );
}

function ProductCard({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const [editing, setEditing] = useState(false);
  const [pname, setPname] = useState(product.name);
  const [desc, setDesc] = useState(product.description ?? "");
  const [fundId, setFundId] = useState(product.fund_id ?? "");
  const [active, setActive] = useState(product.is_active);
  const [images, setImages] = useState<string[]>(product.images ?? (product.image_url ? [product.image_url] : []));
  const saveProduct = useMutation({
    mutationFn: () => api.commerce.updateProduct(product.id, { name: pname, description: desc || undefined, fund_id: fundId || undefined, is_active: active, images }),
    onSuccess: () => { setEditing(false); onChanged(); toast.success("Product saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const delProduct = useMutation({
    mutationFn: () => api.commerce.deleteProduct(product.id),
    onSuccess: () => { onChanged(); toast.success("Product deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const [vname, setVname] = useState("");
  const [price, setPrice] = useState("");
  const [compare, setCompare] = useState("");
  const [stock, setStock] = useState("");
  const addVariant = useMutation({
    mutationFn: () => api.commerce.addVariant(product.id, { name: vname, price_cents: dollars(price), compare_at_cents: compare ? dollars(compare) : undefined, on_hand: parseInt(stock || "0", 10) }),
    onSuccess: () => { setVname(""); setPrice(""); setCompare(""); setStock(""); onChanged(); toast.success("Variant added"); },
  });

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            {product.name}
            <Badge variant={product.is_active ? "success" : "muted"} dot>{product.is_active ? "Active" : "Draft"}</Badge>
          </CardTitle>
          <span className="text-xs text-muted-foreground">/{product.slug}{product.description ? ` · ${product.description}` : ""}</span>
        </div>
        <button onClick={() => setEditing((v) => !v)} className="shrink-0 text-xs text-muted-foreground hover:text-foreground">{editing ? "Close" : "Edit"}</button>
      </CardHeader>
      <CardContent>
        {editing && (
          <div className="mb-4 space-y-2 rounded-lg border bg-muted/30 p-3">
            <div className="space-y-1.5"><Label>Name</Label><Input value={pname} onChange={(e) => setPname(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Short description" /></div>
            <div className="space-y-1.5">
              <Label>Product images</Label>
              <ImageGalleryEditor value={images} onChange={setImages} />
            </div>
            <div className="space-y-1.5"><Label>Proceeds fund</Label>
              <Select value={fundId} onValueChange={setFundId}><SelectTrigger className="h-8"><SelectValue placeholder="General" /></SelectTrigger>
                <SelectContent>{(funds.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active (visible in store)</label>
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={saveProduct.isPending || !pname} onClick={() => saveProduct.mutate()}>Save product</Button>
              <Button size="sm" variant="ghost" className="text-destructive" disabled={delProduct.isPending}
                onClick={() => { if (confirm(`Delete "${product.name}" and its variants?`)) delProduct.mutate(); }}>Delete</Button>
            </div>
          </div>
        )}
        <ul className="space-y-1.5">
          {product.variants?.length ? product.variants.map((v) => <VariantRow key={v.id} v={v} onChanged={onChanged} />) : <li className="text-sm text-muted-foreground">No variants</li>}
        </ul>
        <div className="mt-3 flex flex-wrap gap-1">
          <Input className="h-8 w-24" value={vname} onChange={(e) => setVname(e.target.value)} placeholder="Variant" />
          <Input className="h-8 w-16" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" />
          <Input className="h-8 w-20" value={compare} onChange={(e) => setCompare(e.target.value)} placeholder="Was $" />
          <Input className="h-8 w-14" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="qty" />
          <Button size="sm" disabled={!price || addVariant.isPending} onClick={() => addVariant.mutate()}>Add</Button>
        </div>
      </CardContent>
    </Card>
  );
}
