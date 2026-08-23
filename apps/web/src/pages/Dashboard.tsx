import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";

export function Dashboard() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const lists = useQuery({ queryKey: ["lists"], queryFn: api.lists.all });

  return (
    <Layout>
      <h2 className="mb-4 text-xl font-semibold text-slate-900">Dashboard</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card title="Signed in as">
          {me.data ? (
            <>
              <p className="text-lg font-medium text-slate-900">{me.data.email}</p>
              <p className="text-sm text-slate-500">
                {me.data.roles.join(", ")} · {me.data.chapter_scopes?.length ? me.data.chapter_scopes.join(", ") : "all chapters"}
              </p>
            </>
          ) : (
            <p className="text-slate-400">…</p>
          )}
        </Card>
        <Card title="Quick links">
          <div className="flex flex-col gap-1 text-sm">
            <Link to="/contacts" className="text-blue-700 hover:underline">Browse contacts →</Link>
            <Link to="/lists" className="text-blue-700 hover:underline">Lists & segments →</Link>
            <a href="http://localhost:8080/docs" className="text-blue-700 hover:underline">API docs →</a>
          </div>
        </Card>
        <Card title="Lists & segments">
          {lists.data ? (
            <ul className="space-y-1 text-sm">
              {lists.data.slice(0, 5).map((l) => (
                <li key={l.id} className="flex justify-between">
                  <span className="text-slate-700">{l.name}</span>
                  <span className="text-slate-400">{l.count}</span>
                </li>
              ))}
              {lists.data.length === 0 && <li className="text-slate-400">None yet</li>}
            </ul>
          ) : (
            <p className="text-slate-400">…</p>
          )}
        </Card>
      </div>
    </Layout>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </div>
  );
}
