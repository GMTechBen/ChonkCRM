import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";

export function Contacts() {
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["contacts", q],
    queryFn: () => api.contacts.search(q),
  });

  return (
    <Layout>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold text-slate-900">Contacts</h2>
        {data && <span className="text-sm text-slate-500">{data.total} total</span>}
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by name or email…"
        className="mb-4 w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
      />

      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Email</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">Loading…</td></tr>
            )}
            {data?.contacts.map((c) => (
              <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50">
                <td className="px-4 py-2">
                  <Link to={`/contacts/${c.id}`} className="font-medium text-blue-700 hover:underline">
                    {c.display_name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-slate-500">{c.kind}</td>
                <td className="px-4 py-2 text-slate-500">{c.emails?.[0]?.address ?? "—"}</td>
              </tr>
            ))}
            {data && data.contacts.length === 0 && (
              <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No contacts found</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Layout>
  );
}
