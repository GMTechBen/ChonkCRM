import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";

export function Comms() {
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });
  const journeys = useQuery({ queryKey: ["journeys"], queryFn: api.comms.journeys });

  const [tn, setTn] = useState("");
  const [ts, setTs] = useState("");
  const [tb, setTb] = useState("");
  const createTpl = useMutation({
    mutationFn: () => api.comms.createTemplate({ name: tn, channel: "email", subject: ts, body: tb }),
    onSuccess: () => { setTn(""); setTs(""); setTb(""); qc.invalidateQueries({ queryKey: ["templates"] }); },
  });

  const [jn, setJn] = useState("");
  const [jt, setJt] = useState("");
  const createJourney = useMutation({
    mutationFn: () => api.comms.createJourney({ name: jn, trigger_event: jt || undefined }),
    onSuccess: () => { setJn(""); setJt(""); qc.invalidateQueries({ queryKey: ["journeys"] }); },
  });

  return (
    <Layout>
      <h2 className="mb-4 text-xl font-semibold text-slate-900">Communications</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Email templates">
          <div className="mb-3 space-y-2">
            <input value={tn} onChange={(e) => setTn(e.target.value)} placeholder="Name" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <input value={ts} onChange={(e) => setTs(e.target.value)} placeholder="Subject (supports {{first_name}})" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <textarea value={tb} onChange={(e) => setTb(e.target.value)} placeholder="Body HTML with {{first_name}}" rows={3} className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            <button disabled={!tn || !tb || createTpl.isPending} onClick={() => createTpl.mutate()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Create template</button>
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {templates.data?.map((t) => (
              <li key={t.id} className="flex justify-between py-2">
                <span className="text-slate-800">{t.name}</span>
                <span className="text-xs text-slate-400">{t.channel}</span>
              </li>
            ))}
            {templates.data?.length === 0 && <li className="py-3 text-slate-400">No templates yet</li>}
          </ul>
        </Panel>

        <Panel title="Journeys (drip sequences)">
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div className="flex-1"><label className="block text-xs text-slate-500">Name</label>
              <input value={jn} onChange={(e) => setJn(e.target.value)} placeholder="Welcome Series" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
            <div><label className="block text-xs text-slate-500">Trigger event (optional)</label>
              <input value={jt} onChange={(e) => setJt(e.target.value)} placeholder="donation.completed" className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
            <button disabled={!jn || createJourney.isPending} onClick={() => createJourney.mutate()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Create</button>
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {journeys.data?.map((j) => (
              <li key={j.id} className="py-2">
                <div className="flex justify-between">
                  <span className="font-medium text-slate-800">{j.name}</span>
                  <span className="text-xs text-slate-400">{j.trigger_event ? `on ${j.trigger_event}` : "manual"}</span>
                </div>
                <p className="text-xs text-slate-500">{(j.steps ?? []).map((s) => s.kind).join(" → ") || "no steps yet"}</p>
              </li>
            ))}
            {journeys.data?.length === 0 && <li className="py-3 text-slate-400">No journeys yet</li>}
          </ul>
        </Panel>
      </div>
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
