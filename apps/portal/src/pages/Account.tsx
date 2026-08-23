import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, money, token } from "../lib/api";

export function Account() {
  const nav = useNavigate();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const giving = useQuery({ queryKey: ["giving"], queryFn: api.giving });
  const memberships = useQuery({ queryKey: ["memberships"], queryFn: api.memberships });
  const registrations = useQuery({ queryKey: ["registrations"], queryFn: api.registrations });

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <h1 className="text-lg font-semibold text-slate-900">My Account</h1>
        <button onClick={() => { token.clear(); nav("/login"); }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Sign out</button>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 p-6">
        {me.data && (
          <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
            <p className="text-sm text-slate-500">Welcome back,</p>
            <p className="text-2xl font-semibold text-slate-900">{me.data.name}</p>
            <p className="text-sm text-slate-500">{me.data.email}</p>
            {me.data.entitlements.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1">
                {me.data.entitlements.map((e) => (
                  <span key={e} className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">{e}</span>
                ))}
              </div>
            )}
          </div>
        )}

        <Card title="Memberships">
          {memberships.data?.length ? (
            <ul className="space-y-2 text-sm">
              {memberships.data.map((m) => (
                <li key={m.id} className="flex justify-between">
                  <span className="text-slate-800">{m.type_name}</span>
                  <span className="text-slate-500">{m.status}{m.end_date ? ` · renews ${m.end_date.slice(0, 10)}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No memberships yet</Empty>}
        </Card>

        <Card title="Giving history">
          {giving.data?.length ? (
            <table className="w-full text-sm">
              <tbody>
                {giving.data.map((o) => (
                  <tr key={o.id} className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-800">{money(o.total_cents, o.currency)}</td>
                    <td className="py-1.5 text-slate-500">{o.status}</td>
                    <td className="py-1.5 text-right text-xs text-slate-400">{new Date(o.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No gifts yet</Empty>}
        </Card>

        <Card title="Event registrations">
          {registrations.data?.length ? (
            <ul className="space-y-1 text-sm">
              {registrations.data.map((r) => (
                <li key={r.id} className="flex justify-between">
                  <span className="text-slate-800">{r.contact_name}</span>
                  <span className="text-slate-500">{r.status}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No registrations yet</Empty>}
        </Card>
      </main>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
      <h2 className="mb-3 text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </div>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-slate-400">{children}</p>;
}
