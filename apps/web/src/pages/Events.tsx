import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";

export function Events() {
  const qc = useQueryClient();
  const events = useQuery({ queryKey: ["events"], queryFn: api.events.list });
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [capacity, setCapacity] = useState("");
  const create = useMutation({
    mutationFn: () => api.events.create({ slug, title, capacity: parseInt(capacity || "0", 10) }),
    onSuccess: () => { setSlug(""); setTitle(""); setCapacity(""); qc.invalidateQueries({ queryKey: ["events"] }); },
  });

  return (
    <Layout>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold text-slate-900">Events</h2>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div><label className="block text-xs text-slate-500">Slug</label>
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="trail-day" className="w-36 rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
        <div className="flex-1"><label className="block text-xs text-slate-500">Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Trail Work Day" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
        <div><label className="block text-xs text-slate-500">Capacity</label>
          <input value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="0" className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
        <button disabled={!slug || !title || create.isPending} onClick={() => create.mutate()}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">Create</button>
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">Event</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Registered</th></tr>
          </thead>
          <tbody>
            {events.data?.map((e) => (
              <tr key={e.id} className="border-b border-slate-100 hover:bg-slate-50">
                <td className="px-4 py-2"><Link to={`/events/${e.id}`} className="font-medium text-blue-700 hover:underline">{e.title}</Link></td>
                <td className="px-4 py-2 text-slate-500">{e.event_type ?? "—"}</td>
                <td className="px-4 py-2 text-slate-500">{e.status}</td>
                <td className="px-4 py-2 text-right text-slate-500">{e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""}</td>
              </tr>
            ))}
            {events.data && events.data.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">No events yet</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Layout>
  );
}
