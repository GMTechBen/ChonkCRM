import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import { Layout } from "../components/Layout";

export function EventDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const event = useQuery({ queryKey: ["event", id], queryFn: () => api.events.get(id) });
  const participants = useQuery({ queryKey: ["participants", id], queryFn: () => api.events.participants(id) });

  const [priceLabel, setPriceLabel] = useState("");
  const [priceAmt, setPriceAmt] = useState("");
  const addPrice = useMutation({
    mutationFn: () => api.events.addPrice(id, priceLabel, Math.round(parseFloat(priceAmt || "0") * 100)),
    onSuccess: () => { setPriceLabel(""); setPriceAmt(""); qc.invalidateQueries({ queryKey: ["event", id] }); },
  });

  const [q, setQ] = useState("");
  const search = useQuery({ queryKey: ["csearch", q], queryFn: () => api.contacts.search(q), enabled: q.length > 1 });
  const [priceId, setPriceId] = useState("");
  const register = useMutation({
    mutationFn: (contactId: string) => api.events.register(id, contactId, priceId || undefined),
    onSuccess: () => { setQ(""); qc.invalidateQueries({ queryKey: ["participants", id] }); qc.invalidateQueries({ queryKey: ["event", id] }); },
  });
  const checkin = useMutation({
    mutationFn: (regId: string) => api.events.checkin(regId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["participants", id] }),
  });

  const e = event.data;
  return (
    <Layout>
      <Link to="/events" className="text-sm text-blue-700 hover:underline">← Events</Link>
      {!e ? <p className="mt-4 text-slate-400">Loading…</p> : (
        <>
          <div className="mt-2 mb-6">
            <h2 className="text-2xl font-semibold text-slate-900">{e.title}</h2>
            <p className="text-sm text-slate-500">
              {e.event_type ?? "event"} · {e.status} · {e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""} registered
              {e.start_at ? ` · ${new Date(e.start_at).toLocaleDateString()}` : ""}
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-1">
              <Panel title="Prices">
                {e.prices?.length ? (
                  <ul className="mb-3 space-y-1 text-sm">
                    {e.prices.map((p) => (
                      <li key={p.id} className="flex justify-between"><span className="text-slate-700">{p.label}</span><span className="font-medium">{money(p.amount_cents, p.currency)}</span></li>
                    ))}
                  </ul>
                ) : <p className="mb-3 text-sm text-slate-400">Free event (no prices)</p>}
                <div className="flex gap-2">
                  <input value={priceLabel} onChange={(ev) => setPriceLabel(ev.target.value)} placeholder="Label" className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                  <input value={priceAmt} onChange={(ev) => setPriceAmt(ev.target.value)} placeholder="$" className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                  <button disabled={!priceLabel || addPrice.isPending} onClick={() => addPrice.mutate()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">Add</button>
                </div>
              </Panel>

              <Panel title="Register a contact">
                {e.prices && e.prices.length > 0 && (
                  <select value={priceId} onChange={(ev) => setPriceId(ev.target.value)} className="mb-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                    <option value="">Free / no price</option>
                    {e.prices.map((p) => <option key={p.id} value={p.id}>{p.label} — {money(p.amount_cents)}</option>)}
                  </select>
                )}
                <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search contacts…" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                {q.length > 1 && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm">
                    {search.data?.contacts.map((c) => (
                      <li key={c.id} className="flex justify-between">
                        <span className="text-slate-700">{c.display_name}</span>
                        <button onClick={() => register.mutate(c.id)} className="text-xs text-blue-700 hover:underline">Register</button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>

            <div className="lg:col-span-2">
              <Panel title={`Participants (${participants.data?.length ?? 0})`}>
                <table className="w-full text-sm">
                  <tbody>
                    {participants.data?.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="py-1.5 text-slate-800">{r.contact_name}</td>
                        <td className="py-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-xs ${r.status === "attended" ? "bg-green-100 text-green-700" : r.status === "waitlisted" ? "bg-amber-100 text-amber-700" : r.status === "cancelled" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`}>{r.status}</span>
                        </td>
                        <td className="py-1.5 text-slate-500">{r.amount_cents > 0 ? money(r.amount_cents) : "—"}</td>
                        <td className="py-1.5 text-right">
                          {r.status !== "attended" && r.status !== "cancelled" && (
                            <button onClick={() => checkin.mutate(r.id)} className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-50">Check in</button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {participants.data && participants.data.length === 0 && (
                      <tr><td colSpan={4} className="py-6 text-center text-slate-400">No participants yet</td></tr>
                    )}
                  </tbody>
                </table>
              </Panel>
            </div>
          </div>
        </>
      )}
    </Layout>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </div>
  );
}
