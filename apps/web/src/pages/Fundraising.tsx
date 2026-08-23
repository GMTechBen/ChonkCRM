import { useQuery } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import { Layout } from "../components/Layout";

export function Fundraising() {
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });
  const summary = useQuery({ queryKey: ["giving-summary"], queryFn: api.fundraising.summary });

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
