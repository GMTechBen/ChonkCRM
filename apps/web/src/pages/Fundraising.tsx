import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import { Layout } from "../components/Layout";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

export function Fundraising() {
  const qc = useQueryClient();
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.fundraising.summary });
  const pages = useQuery({ queryKey: ["donation-pages"], queryFn: api.fundraising.donationPages });
  const p2p = useQuery({ queryKey: ["p2p"], queryFn: api.fundraising.p2pPages });

  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const createPage = useMutation({
    mutationFn: () => api.fundraising.createDonationPage({ slug, title }),
    onSuccess: () => { setSlug(""); setTitle(""); qc.invalidateQueries({ queryKey: ["donation-pages"] }); },
  });

  return (
    <Layout>
      <h2 className="mb-4 text-xl font-semibold text-slate-900">Fundraising</h2>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Giving (last 12 months)">
          {summary.data ? (
            <>
              <p className="text-3xl font-semibold text-slate-900">{money(summary.data.total_cents)}</p>
              <p className="text-sm text-slate-500">{summary.data.count} gifts</p>
              <div className="mt-3 space-y-1">
                {summary.data.by_fund.map((b) => (
                  <div key={b.key} className="flex justify-between text-sm">
                    <span className="text-slate-600">{b.label}</span>
                    <span className="font-medium text-slate-800">{money(b.cents)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : <p className="text-slate-400">…</p>}
        </Panel>

        <Panel title="Campaigns">
          {campaigns.data?.length ? (
            <div className="space-y-3">
              {campaigns.data.map((c) => {
                const pct = c.goal_cents > 0 ? Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100)) : 0;
                return (
                  <div key={c.id}>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-700">{c.name}</span>
                      <span className="text-slate-500">{money(c.raised_cents)}{c.goal_cents > 0 ? ` / ${money(c.goal_cents)}` : ""}</span>
                    </div>
                    <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-slate-900" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : <p className="text-sm text-slate-400">No campaigns</p>}
        </Panel>

        <Panel title="Funds">
          {funds.data?.length ? (
            <ul className="space-y-1 text-sm">
              {funds.data.map((f) => (
                <li key={f.id} className="flex justify-between">
                  <span className="text-slate-700">{f.name}</span>
                  <span className="text-xs text-slate-400">{f.is_deductible ? "deductible" : "non-deductible"}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">No funds</p>}
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Donation pages (embeddable)">
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs text-slate-500">Slug</label>
              <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="spring"
                className="w-32 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </div>
            <div className="flex-1">
              <label className="block text-xs text-slate-500">Title</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spring Appeal"
                className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </div>
            <button disabled={!slug || !title || createPage.isPending} onClick={() => createPage.mutate()}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
              Create
            </button>
          </div>
          {pages.data?.length ? (
            <ul className="space-y-3">
              {pages.data.map((p) => (
                <li key={p.id} className="rounded-md bg-slate-50 p-3">
                  <div className="flex justify-between">
                    <span className="font-medium text-slate-800">{p.title}</span>
                    <span className="text-xs text-slate-400">/{p.slug}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Embed snippet:</p>
                  <code className="mt-1 block overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-100">
                    {`<div id="give"></div>\n<script src="${API_URL}/embed/opencrm-embed.js"></script>\n<script>OpenCRM.mountDonation('#give',{apiUrl:'${API_URL}',pageSlug:'${p.slug}'})</script>`}
                  </code>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-400">No donation pages yet</p>}
        </Panel>

        <Panel title="Peer-to-peer pages">
          {p2p.data?.length ? (
            <div className="space-y-3">
              {p2p.data.map((p) => {
                const pct = p.goal_cents > 0 ? Math.min(100, Math.round((p.raised_cents / p.goal_cents) * 100)) : 0;
                return (
                  <div key={p.id}>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-700">{p.title} <span className="text-slate-400">by {p.owner_name}</span></span>
                      <span className="text-slate-500">{money(p.raised_cents)}{p.goal_cents > 0 ? ` / ${money(p.goal_cents)}` : ""}</span>
                    </div>
                    <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : <p className="text-sm text-slate-400">No peer-to-peer pages yet</p>}
        </Panel>
      </div>
    </Layout>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </div>
  );
}
