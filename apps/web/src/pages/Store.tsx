import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import { Layout } from "../components/Layout";
import { PageHeader } from "@/components/PageHeader";

export function Store() {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ["products"], queryFn: api.commerce.products });
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api.commerce.createProduct({ slug, name }),
    onSuccess: () => { setSlug(""); setName(""); qc.invalidateQueries({ queryKey: ["products"] }); },
  });

  return (
    <Layout>
      <PageHeader title="Store" description="Products & merchandise" />

      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div><label className="block text-xs text-slate-500">Slug</label>
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="water-bottle" className="w-40 rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
        <div className="flex-1"><label className="block text-xs text-slate-500">Product name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Trail Water Bottle" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
        <button disabled={!slug || !name || create.isPending} onClick={() => create.mutate()}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">Create product</button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.data?.map((p) => <ProductCard key={p.id} product={p} onChanged={() => qc.invalidateQueries({ queryKey: ["products"] })} />)}
        {products.data && products.data.length === 0 && <p className="text-sm text-slate-400">No products yet</p>}
      </div>
    </Layout>
  );
}

function ProductCard({ product, onChanged }: { product: import("../lib/api").Product; onChanged: () => void }) {
  const [vname, setVname] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const addVariant = useMutation({
    mutationFn: () => api.commerce.addVariant(product.id, {
      name: vname, price_cents: Math.round(parseFloat(price || "0") * 100), on_hand: parseInt(stock || "0", 10),
    }),
    onSuccess: () => { setVname(""); setPrice(""); setStock(""); onChanged(); },
  });
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-900">{product.name}</h3>
        <span className="text-xs text-slate-400">/{product.slug}</span>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {product.variants?.length ? product.variants.map((v) => (
          <li key={v.id} className="flex justify-between">
            <span className="text-slate-700">{v.name || "Default"}</span>
            <span className="text-slate-500">{money(v.price_cents)} · {v.on_hand} in stock</span>
          </li>
        )) : <li className="text-slate-400">No variants</li>}
      </ul>
      <div className="mt-3 flex gap-1">
        <input value={vname} onChange={(e) => setVname(e.target.value)} placeholder="Variant" className="w-20 rounded-md border border-slate-300 px-2 py-1 text-xs" />
        <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" className="w-16 rounded-md border border-slate-300 px-2 py-1 text-xs" />
        <input value={stock} onChange={(e) => setStock(e.target.value)} placeholder="qty" className="w-14 rounded-md border border-slate-300 px-2 py-1 text-xs" />
        <button disabled={!price || addVariant.isPending} onClick={() => addVariant.mutate()}
          className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Add</button>
      </div>
    </div>
  );
}
