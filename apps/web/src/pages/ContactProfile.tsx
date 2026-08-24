import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "../lib/api";
import { Layout } from "../components/Layout";
import { AIPanel } from "../components/AIPanel";

export function ContactProfile() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const contact = useQuery({ queryKey: ["contact", id], queryFn: () => api.contacts.get(id) });
  const notes = useQuery({ queryKey: ["notes", id], queryFn: () => api.contacts.notes(id) });
  const acts = useQuery({ queryKey: ["acts", id], queryFn: () => api.contacts.activities(id) });
  const rels = useQuery({ queryKey: ["rels", id], queryFn: () => api.contacts.relationships(id) });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });

  const giving = useQuery({ queryKey: ["giving", id], queryFn: () => api.fundraising.giving(id) });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const memberships = useQuery({ queryKey: ["memberships", id], queryFn: () => api.memberships.forContact(id) });
  const mtypes = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const [joinType, setJoinType] = useState("");
  const joinM = useMutation({
    mutationFn: () => api.memberships.join(id, joinType),
    onSuccess: () => { setJoinType(""); qc.invalidateQueries({ queryKey: ["memberships", id] }); qc.invalidateQueries({ queryKey: ["giving", id] }); },
  });
  const renewM = useMutation({
    mutationFn: (mid: string) => api.memberships.renew(mid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["memberships", id] }),
  });

  const vol = useQuery({ queryKey: ["vol", id], queryFn: () => api.volunteer.summary(id) });
  const skillCat = useQuery({ queryKey: ["skillCat"], queryFn: api.volunteer.skills });
  const certCat = useQuery({ queryKey: ["certCat"], queryFn: api.volunteer.certs });
  const [skillId, setSkillId] = useState("");
  const [certId, setCertId] = useState("");
  const [hoursVal, setHoursVal] = useState("");
  const invVol = () => qc.invalidateQueries({ queryKey: ["vol", id] });
  const attachSkill = useMutation({ mutationFn: () => api.volunteer.attachSkill(id, skillId), onSuccess: () => { setSkillId(""); invVol(); } });
  const issueCert = useMutation({ mutationFn: () => api.volunteer.issueCert(id, certId), onSuccess: () => { setCertId(""); invVol(); } });
  const logHours = useMutation({ mutationFn: () => api.volunteer.logHours(id, parseFloat(hoursVal || "0"), ""), onSuccess: () => { setHoursVal(""); invVol(); } });

  const templates = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });
  const [emailTpl, setEmailTpl] = useState("");
  const [emailMsg, setEmailMsg] = useState("");
  const sendEmail = useMutation({
    mutationFn: () => api.comms.sendEmail(id, emailTpl),
    onSuccess: () => setEmailMsg("Sent ✓"),
    onError: (e) => setEmailMsg(e instanceof Error ? e.message : "Failed"),
  });

  const [note, setNote] = useState("");
  const addNote = useMutation({
    mutationFn: () => api.contacts.addNote(id, "", note),
    onSuccess: () => { setNote(""); qc.invalidateQueries({ queryKey: ["notes", id] }); },
  });

  const [amount, setAmount] = useState("");
  const [fundId, setFundId] = useState("");
  const [method, setMethod] = useState("cash");
  const addDonation = useMutation({
    mutationFn: () => api.fundraising.recordDonation({
      contact_id: id,
      amount_cents: Math.round(parseFloat(amount || "0") * 100),
      fund_id: fundId || undefined,
      method,
    }),
    onSuccess: () => {
      setAmount("");
      qc.invalidateQueries({ queryKey: ["giving", id] });
      qc.invalidateQueries({ queryKey: ["acts", id] });
    },
  });
  const givingTotal = (giving.data ?? [])
    .filter((o) => o.status === "completed")
    .reduce((s, o) => s + o.total_cents, 0);

  const c = contact.data;
  const tagLabels = (c?.tag_ids ?? []).map(
    (tid) => tags.data?.find((t) => t.id === tid)?.label ?? tid,
  );

  return (
    <Layout>
      <Link to="/contacts" className="text-sm text-blue-700 hover:underline">← Contacts</Link>
      {!c ? (
        <p className="mt-4 text-slate-400">Loading…</p>
      ) : (
        <>
          <div className="mt-2 mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-semibold text-slate-900">{c.display_name}</h2>
              <p className="text-sm text-slate-500">{c.kind}{c.lifecycle_stage ? ` · ${c.lifecycle_stage}` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              {tagLabels.map((t) => (
                <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{t}</span>
              ))}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="space-y-6 lg:col-span-1">
              <Panel title="Contact details">
                <Detail label="Emails" values={(c.emails ?? []).map((e) => e.address)} />
                <Detail label="Phones" values={(c.phones ?? []).map((p) => p.number_e164)} />
                <Detail
                  label="Addresses"
                  values={(c.addresses ?? []).map((a) => [a.line1, a.city, a.postal_code].filter(Boolean).join(", "))}
                />
                <Detail label="Do not email" values={[c.do_not_email ? "Yes" : "No"]} />
              </Panel>

              <Panel title="Custom fields">
                {Object.keys(c.custom ?? {}).length === 0 ? (
                  <p className="text-sm text-slate-400">None</p>
                ) : (
                  <dl className="space-y-1 text-sm">
                    {Object.entries(c.custom).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4">
                        <dt className="text-slate-500">{k}</dt>
                        <dd className="text-right font-medium text-slate-800">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </Panel>

              <Panel title="Membership">
                {memberships.data?.length ? (
                  <ul className="mb-3 space-y-2">
                    {memberships.data.map((m) => (
                      <li key={m.id} className="flex items-center justify-between text-sm">
                        <span className="text-slate-800">
                          {m.type_name}{" "}
                          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${m.status === "current" ? "bg-green-100 text-green-700" : m.status === "grace" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>{m.status}</span>
                        </span>
                        <span className="flex items-center gap-2 text-xs text-slate-400">
                          {m.end_date ? `ends ${m.end_date.slice(0, 10)}` : "lifetime"}
                          <button onClick={() => renewM.mutate(m.id)} className="rounded border border-slate-300 px-2 py-0.5 text-slate-600 hover:bg-slate-50">Renew</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-3 text-sm text-slate-400">No memberships</p>
                )}
                <div className="flex gap-2">
                  <select value={joinType} onChange={(e) => setJoinType(e.target.value)}
                    className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                    <option value="">Add membership…</option>
                    {mtypes.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <button disabled={!joinType || joinM.isPending} onClick={() => joinM.mutate()}
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                    Join
                  </button>
                </div>
              </Panel>

              <Panel title={`Volunteer · ${vol.data?.hours_total ?? 0} hrs`}>
                <div className="mb-2">
                  <p className="text-xs uppercase tracking-wide text-slate-400">Skills</p>
                  <div className="flex flex-wrap gap-1">
                    {vol.data?.skills.length ? vol.data.skills.map((s) => (
                      <span key={s.id} className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">{s.name}</span>
                    )) : <span className="text-sm text-slate-400">None</span>}
                  </div>
                  <div className="mt-1 flex gap-1">
                    <select value={skillId} onChange={(e) => setSkillId(e.target.value)} className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs">
                      <option value="">Add skill…</option>
                      {skillCat.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <button disabled={!skillId} onClick={() => attachSkill.mutate()} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Add</button>
                  </div>
                </div>
                <div className="mb-2">
                  <p className="text-xs uppercase tracking-wide text-slate-400">Certifications</p>
                  {vol.data?.certs.length ? vol.data.certs.map((c) => (
                    <p key={c.id} className="text-sm">
                      {c.name} <span className={`rounded-full px-2 py-0.5 text-xs ${c.status === "active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>{c.status}</span>
                    </p>
                  )) : <p className="text-sm text-slate-400">None</p>}
                  <div className="mt-1 flex gap-1">
                    <select value={certId} onChange={(e) => setCertId(e.target.value)} className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs">
                      <option value="">Issue cert…</option>
                      {certCat.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button disabled={!certId} onClick={() => issueCert.mutate()} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Issue</button>
                  </div>
                </div>
                <div className="mt-1 flex gap-1">
                  <input value={hoursVal} onChange={(e) => setHoursVal(e.target.value)} placeholder="Log hours" className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs" />
                  <button disabled={!hoursVal} onClick={() => logHours.mutate()} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50">Log</button>
                </div>
              </Panel>

              <Panel title="Send email">
                <div className="flex gap-1">
                  <select value={emailTpl} onChange={(e) => { setEmailTpl(e.target.value); setEmailMsg(""); }} className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                    <option value="">Choose template…</option>
                    {templates.data?.filter((t) => t.channel === "email").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <button disabled={!emailTpl || sendEmail.isPending} onClick={() => sendEmail.mutate()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">Send</button>
                </div>
                {emailMsg && <p className="mt-1 text-xs text-slate-500">{emailMsg}</p>}
              </Panel>

              <AIPanel contactId={id} />

              <Panel title="Relationships">
                {rels.data?.length ? (
                  <ul className="space-y-1 text-sm">
                    {rels.data.map((r) => (
                      <li key={r.id}>
                        <span className="text-slate-500">{r.role}</span>{" "}
                        <Link to={`/contacts/${r.other_contact_id}`} className="text-blue-700 hover:underline">{r.other_name}</Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400">None</p>
                )}
              </Panel>
            </section>

            <section className="space-y-6 lg:col-span-2">
              <Panel title="Notes">
                <div className="mb-3 flex gap-2">
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Add a note…"
                    className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
                  />
                  <button
                    disabled={!note || addNote.isPending}
                    onClick={() => addNote.mutate()}
                    className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                {notes.data?.length ? (
                  <ul className="space-y-2">
                    {notes.data.map((n) => (
                      <li key={n.id} className="rounded-md bg-slate-50 px-3 py-2 text-sm">
                        <p className="text-slate-800">{n.body}</p>
                        <p className="mt-1 text-xs text-slate-400">{new Date(n.created_at).toLocaleString()}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400">No notes yet</p>
                )}
              </Panel>

              <Panel title={`Giving · ${money(givingTotal)} lifetime`}>
                <div className="mb-3 flex flex-wrap items-end gap-2">
                  <div>
                    <label className="block text-xs text-slate-500">Amount</label>
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="50.00"
                      className="w-24 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-slate-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500">Fund</label>
                    <select value={fundId} onChange={(e) => setFundId(e.target.value)}
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                      <option value="">—</option>
                      {funds.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500">Method</label>
                    <select value={method} onChange={(e) => setMethod(e.target.value)}
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                      <option value="cash">Cash</option>
                      <option value="check">Check</option>
                      <option value="card">Card</option>
                    </select>
                  </div>
                  <button
                    disabled={!amount || addDonation.isPending}
                    onClick={() => addDonation.mutate()}
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Record gift
                  </button>
                </div>
                {giving.data?.length ? (
                  <table className="w-full text-sm">
                    <tbody>
                      {giving.data.map((o) => (
                        <tr key={o.id} className="border-b border-slate-100">
                          <td className="py-1.5 text-slate-800">{money(o.total_cents, o.currency)}</td>
                          <td className="py-1.5 text-slate-500">{o.payments?.[0]?.method ?? "—"}</td>
                          <td className="py-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-xs ${o.status === "completed" ? "bg-green-100 text-green-700" : o.status.includes("refund") ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{o.status}</span>
                          </td>
                          <td className="py-1.5 text-right text-xs text-slate-400">{new Date(o.created_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-sm text-slate-400">No gifts yet</p>
                )}
              </Panel>

              <Panel title="Activity timeline">
                {acts.data?.length ? (
                  <ol className="relative space-y-4 border-l border-slate-200 pl-4">
                    {acts.data.map((a) => (
                      <li key={a.id}>
                        <div className="absolute -left-1.5 mt-1 h-3 w-3 rounded-full bg-slate-300" />
                        <p className="text-sm font-medium text-slate-800">
                          {a.type}{a.subject ? ` · ${a.subject}` : ""}
                        </p>
                        <p className="text-xs text-slate-400">{new Date(a.occurred_at).toLocaleString()}</p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-slate-400">No activity yet</p>
                )}
              </Panel>
            </section>
          </div>
        </>
      )}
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

function Detail({ label, values }: { label: string; values: string[] }) {
  const filtered = values.filter(Boolean);
  return (
    <div className="mb-2">
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      {filtered.length ? (
        filtered.map((v, i) => <p key={i} className="text-sm text-slate-800">{v}</p>)
      ) : (
        <p className="text-sm text-slate-400">—</p>
      )}
    </div>
  );
}
