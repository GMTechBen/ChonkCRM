import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";
import { PageHeader } from "@/components/PageHeader";

export function Volunteers() {
  const qc = useQueryClient();
  const opps = useQuery({ queryKey: ["opportunities"], queryFn: api.volunteer.opportunities });
  const skills = useQuery({ queryKey: ["skillCat"], queryFn: api.volunteer.skills });
  const certs = useQuery({ queryKey: ["certCat"], queryFn: api.volunteer.certs });

  const [title, setTitle] = useState("");
  const [type, setType] = useState("trail_day");
  const createOpp = useMutation({
    mutationFn: () => api.volunteer.createOpportunity({ title, type }),
    onSuccess: () => { setTitle(""); qc.invalidateQueries({ queryKey: ["opportunities"] }); },
  });
  const [skillName, setSkillName] = useState("");
  const createSkill = useMutation({ mutationFn: () => api.volunteer.createSkill(skillName), onSuccess: () => { setSkillName(""); qc.invalidateQueries({ queryKey: ["skillCat"] }); } });
  const [certName, setCertName] = useState("");
  const [certMonths, setCertMonths] = useState("24");
  const createCert = useMutation({ mutationFn: () => api.volunteer.createCert(certName, parseInt(certMonths || "0", 10)), onSuccess: () => { setCertName(""); qc.invalidateQueries({ queryKey: ["certCat"] }); } });

  return (
    <Layout>
      <PageHeader title="Volunteers" description="Skills, certifications & logged hours" />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel title="Opportunities">
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <div className="flex-1"><label className="block text-xs text-slate-500">Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spring Trail Day" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" /></div>
              <div><label className="block text-xs text-slate-500">Type</label>
                <select value={type} onChange={(e) => setType(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                  <option value="trail_day">Trail day</option><option value="camp">Camp</option>
                  <option value="education">Education</option><option value="event">Event</option><option value="other">Other</option>
                </select></div>
              <button disabled={!title || createOpp.isPending} onClick={() => createOpp.mutate()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Create</button>
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {opps.data?.map((o) => (
                <li key={o.id} className="flex justify-between py-2">
                  <span className="text-slate-800">{o.title}</span>
                  <span className="text-xs text-slate-400">{o.type}{o.needed_count > 0 ? ` · needs ${o.needed_count}` : ""}</span>
                </li>
              ))}
              {opps.data && opps.data.length === 0 && <li className="py-4 text-center text-slate-400">No opportunities yet</li>}
            </ul>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Skills catalog">
            <div className="mb-2 flex gap-1">
              <input value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="Sawyer" className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" />
              <button disabled={!skillName} onClick={() => createSkill.mutate()} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Add</button>
            </div>
            <div className="flex flex-wrap gap-1">
              {skills.data?.map((s) => <span key={s.id} className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">{s.name}</span>)}
            </div>
          </Panel>
          <Panel title="Certifications catalog">
            <div className="mb-2 flex gap-1">
              <input value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="Chainsaw Cert" className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" />
              <input value={certMonths} onChange={(e) => setCertMonths(e.target.value)} placeholder="mo" className="w-14 rounded-md border border-slate-300 px-2 py-1 text-sm" />
              <button disabled={!certName} onClick={() => createCert.mutate()} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Add</button>
            </div>
            <div className="flex flex-wrap gap-1">
              {certs.data?.map((c) => <span key={c.id} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">{c.name}</span>)}
            </div>
          </Panel>
        </div>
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
