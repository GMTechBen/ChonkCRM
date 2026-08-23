import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, token } from "../lib/api";

export function Dashboard() {
  const nav = useNavigate();
  const { data, isLoading, error } = useQuery({ queryKey: ["me"], queryFn: api.me });

  function logout() {
    token.clear();
    nav("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <h1 className="text-lg font-semibold text-slate-900">OpenCRM</h1>
        <button
          onClick={logout}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          Sign out
        </button>
      </header>

      <main className="mx-auto max-w-3xl p-6">
        <h2 className="mb-4 text-xl font-semibold text-slate-900">Dashboard</h2>

        {isLoading && <p className="text-slate-500">Loading…</p>}
        {error && <p className="text-red-600">{(error as Error).message}</p>}

        {data && (
          <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
            <p className="text-sm text-slate-500">Signed in as</p>
            <p className="text-lg font-medium text-slate-900">{data.email}</p>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
              <Info label="Kind" value={data.kind} />
              <Info label="Roles" value={data.roles.join(", ") || "—"} />
              <Info label="Permissions" value={data.permissions.join(", ") || "—"} />
              <Info
                label="Chapter scope"
                value={data.chapter_scopes?.join(", ") || "All chapters"}
              />
            </dl>
          </div>
        )}
      </main>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  );
}
