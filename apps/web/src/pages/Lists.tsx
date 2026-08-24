import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";
import { PageHeader } from "@/components/PageHeader";

export function Lists() {
  const lists = useQuery({ queryKey: ["lists"], queryFn: api.lists.all });
  const [selected, setSelected] = useState<string | null>(null);
  const members = useQuery({
    queryKey: ["members", selected],
    queryFn: () => api.lists.members(selected!),
    enabled: !!selected,
  });

  return (
    <Layout>
      <PageHeader title="Lists & Segments" description="Static lists and smart segments"
        actions={<Link to="/segments" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">New segment</Link>} />
      <div className="grid gap-6 md:grid-cols-2">
        <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Name</th><th className="px-4 py-2">Kind</th><th className="px-4 py-2 text-right">Members</th></tr>
            </thead>
            <tbody>
              {lists.data?.map((l) => (
                <tr
                  key={l.id}
                  onClick={() => setSelected(l.id)}
                  className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${selected === l.id ? "bg-slate-50" : ""}`}
                >
                  <td className="px-4 py-2 font-medium text-slate-800">{l.name}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${l.kind === "smart" ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>{l.kind}</span>
                  </td>
                  <td className="px-4 py-2 text-right text-slate-500">{l.count}</td>
                </tr>
              ))}
              {lists.data && lists.data.length === 0 && (
                <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No lists yet</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            {selected ? "Members" : "Select a list to preview members"}
          </h3>
          {selected && (
            members.isLoading ? <p className="text-slate-400">Loading…</p> :
            members.data?.length ? (
              <ul className="space-y-1 text-sm">
                {members.data.map((m) => (
                  <li key={m.id}>
                    <Link to={`/contacts/${m.id}`} className="text-blue-700 hover:underline">{m.display_name}</Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-400">No members</p>
          )}
        </div>
      </div>
    </Layout>
  );
}
