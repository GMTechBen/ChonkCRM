import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Pencil } from "lucide-react";
import { api, money } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { AIPanel } from "@/components/AIPanel";
import { CommunityPanel } from "@/components/CommunityPanel";
import { ContactTasks } from "@/components/ContactTasks";
import { ContactTimeline } from "@/components/ContactTimeline";
import { ContactCases } from "@/components/ContactCases";
import { ContactEditSheet } from "@/components/ContactEditSheet";
import { ContactRelationships } from "@/components/ContactRelationships";
import { ContactVolunteerProfile } from "@/components/ContactVolunteerProfile";
import { ContactPreferences } from "@/components/ContactPreferences";
import { ContactReceipts } from "@/components/ContactReceipts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AreaMini } from "@/components/charts";
import { toast } from "@/components/ui/sonner";

const memStatus: Record<string, "success" | "warning" | "muted"> = {
  current: "success", lifetime: "success", grace: "warning", lapsed: "muted", expired: "muted",
};
const giftStatus: Record<string, "success" | "warning" | "muted"> = {
  completed: "success", partially_refunded: "warning", refunded: "muted",
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
function Detail({ label, values }: { label: string; values: string[] }) {
  const f = values.filter(Boolean);
  return (
    <div className="mb-3 last:mb-0">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      {f.length ? f.map((v, i) => <p key={i} className="text-sm">{v}</p>) : <p className="text-sm text-muted-foreground">—</p>}
    </div>
  );
}

export function ContactProfile() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const contact = useQuery({ queryKey: ["contact", id], queryFn: () => api.contacts.get(id) });
  const notes = useQuery({ queryKey: ["notes", id], queryFn: () => api.contacts.notes(id) });
  const acts = useQuery({ queryKey: ["acts", id], queryFn: () => api.contacts.activities(id) });
  const history = useQuery({ queryKey: ["history", id], queryFn: () => api.contacts.history(id) });
  const emails = useQuery({ queryKey: ["emails", id], queryFn: () => api.contacts.emails(id) });
  const sms = useQuery({ queryKey: ["sms", id], queryFn: () => api.contacts.sms(id) });
  const regs = useQuery({ queryKey: ["regs", id], queryFn: () => api.events.forContact(id) });
  const ctasks = useQuery({ queryKey: ["ctasks", id], queryFn: () => api.tasks.forContact(id) });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const giving = useQuery({ queryKey: ["giving", id], queryFn: () => api.fundraising.giving(id) });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const memberships = useQuery({ queryKey: ["memberships", id], queryFn: () => api.memberships.forContact(id) });
  const mtypes = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });
  const vol = useQuery({ queryKey: ["vol", id], queryFn: () => api.volunteer.summary(id) });
  const skillCat = useQuery({ queryKey: ["skillCat"], queryFn: api.volunteer.skills });
  const certCat = useQuery({ queryKey: ["certCat"], queryFn: api.volunteer.certs });
  const templates = useQuery({ queryKey: ["templates"], queryFn: api.comms.templates });

  const [joinType, setJoinType] = useState("");
  const joinM = useMutation({ mutationFn: () => api.memberships.join(id, joinType), onSuccess: () => { setJoinType(""); qc.invalidateQueries({ queryKey: ["memberships", id] }); qc.invalidateQueries({ queryKey: ["giving", id] }); toast.success("Membership added"); } });
  const renewM = useMutation({ mutationFn: (mid: string) => api.memberships.renew(mid), onSuccess: () => { qc.invalidateQueries({ queryKey: ["memberships", id] }); toast.success("Renewed"); } });

  const [skillId, setSkillId] = useState("");
  const [certId, setCertId] = useState("");
  const [hoursVal, setHoursVal] = useState("");
  const invVol = () => qc.invalidateQueries({ queryKey: ["vol", id] });
  const attachSkill = useMutation({ mutationFn: () => api.volunteer.attachSkill(id, skillId), onSuccess: () => { setSkillId(""); invVol(); } });
  const issueCert = useMutation({ mutationFn: () => api.volunteer.issueCert(id, certId), onSuccess: () => { setCertId(""); invVol(); } });
  const logHours = useMutation({ mutationFn: () => api.volunteer.logHours(id, parseFloat(hoursVal || "0"), ""), onSuccess: () => { setHoursVal(""); invVol(); } });

  const [emailTpl, setEmailTpl] = useState("");
  const sendEmail = useMutation({ mutationFn: () => api.comms.sendEmail(id, emailTpl), onSuccess: () => toast.success("Email sent"), onError: (e) => toast.error(e instanceof Error ? e.message : "Failed") });

  const [editOpen, setEditOpen] = useState(false);
  const [note, setNote] = useState("");
  const addNote = useMutation({ mutationFn: () => api.contacts.addNote(id, "", note), onSuccess: () => { setNote(""); qc.invalidateQueries({ queryKey: ["notes", id] }); } });

  const [logType, setLogType] = useState("call");
  const [logSubject, setLogSubject] = useState("");
  const logActivity = useMutation({
    mutationFn: () => api.contacts.logActivity(id, logType, logSubject),
    onSuccess: () => { setLogSubject(""); qc.invalidateQueries({ queryKey: ["acts", id] }); toast.success("Logged"); },
  });

  const [amount, setAmount] = useState("");
  const [fundId, setFundId] = useState("");
  const [method, setMethod] = useState("cash");
  const addDonation = useMutation({
    mutationFn: () => api.fundraising.recordDonation({ contact_id: id, amount_cents: Math.round(parseFloat(amount || "0") * 100), fund_id: fundId || undefined, method }),
    onSuccess: () => { setAmount(""); qc.invalidateQueries({ queryKey: ["giving", id] }); qc.invalidateQueries({ queryKey: ["acts", id] }); toast.success("Gift recorded"); },
  });

  const completed = (giving.data ?? []).filter((o) => o.status === "completed");
  const givingTotal = completed.reduce((s, o) => s + o.total_cents, 0);
  const givingSeries = (() => {
    const by: Record<string, number> = {};
    for (const o of completed) { const m = o.created_at.slice(0, 7); by[m] = (by[m] ?? 0) + o.total_cents; }
    return Object.entries(by).sort().map(([m, cents]) => ({ month: m.slice(5), dollars: cents / 100 }));
  })();
  const c = contact.data;
  const tagLabels = (c?.tag_ids ?? []).map((tid) => tags.data?.find((t) => t.id === tid)?.label ?? tid);
  const initials = (c?.display_name ?? "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <Layout>
      <Link to="/contacts" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Contacts
      </Link>
      {!c ? (
        <p className="mt-4 text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Avatar className="h-12 w-12"><AvatarFallback className="text-base">{initials}</AvatarFallback></Avatar>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">{c.display_name}</h1>
                <p className="text-sm capitalize text-muted-foreground">{c.kind}{c.lifecycle_stage ? ` · ${c.lifecycle_stage}` : ""}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1">{tagLabels.map((t) => <Badge key={t} variant="muted">{t}</Badge>)}</div>
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>
            </div>
          </div>
          <ContactEditSheet contact={c} open={editOpen} onClose={() => setEditOpen(false)} />

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="space-y-6 lg:col-span-1">
              <Panel title="Contact details">
                <Detail label="Emails" values={(c.emails ?? []).map((e) => e.address)} />
                <Detail label="Phones" values={(c.phones ?? []).map((p) => p.number_e164)} />
                <Detail label="Addresses" values={(c.addresses ?? []).map((a) => [a.line1, a.line2, a.city, a.region, a.postal_code].filter(Boolean).join(", "))} />
                {c.birth_date && <Detail label="Birth date" values={[new Date(c.birth_date).toLocaleDateString()]} />}
                {c.is_deceased && <Detail label="Status" values={["Deceased"]} />}
                <Detail label="Do not email" values={[c.do_not_email ? "Yes" : "No"]} />
              </Panel>

              <Panel title="Custom fields">
                {Object.keys(c.custom ?? {}).length === 0 ? (
                  <p className="text-sm text-muted-foreground">None</p>
                ) : (
                  <dl className="space-y-1.5 text-sm">
                    {Object.entries(c.custom).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="text-right font-medium">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </Panel>

              <Panel title="Membership">
                {memberships.data?.length ? (
                  <ul className="mb-3 space-y-2">
                    {memberships.data.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                        <Link to={`/memberships/${m.id}`} className="flex items-center gap-2 hover:underline">
                          {m.type_name} <Badge variant={memStatus[m.status] ?? "muted"} dot>{m.status}</Badge>
                        </Link>
                        <Button size="sm" variant="outline" onClick={() => renewM.mutate(m.id)}>Renew</Button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mb-3 text-sm text-muted-foreground">No memberships</p>}
                <div className="flex gap-2">
                  <Select value={joinType} onValueChange={setJoinType}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Add membership…" /></SelectTrigger>
                    <SelectContent>{mtypes.data?.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button disabled={!joinType || joinM.isPending} onClick={() => joinM.mutate()}>Join</Button>
                </div>
              </Panel>

              <Panel title={`Volunteer · ${vol.data?.hours_total ?? 0} hrs`}>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Skills</p>
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {vol.data?.skills.length ? vol.data.skills.map((s) => <Badge key={s.id} variant="secondary">{s.name}</Badge>) : <span className="text-sm text-muted-foreground">None</span>}
                </div>
                <div className="mb-3 flex gap-1">
                  <Select value={skillId} onValueChange={setSkillId}>
                    <SelectTrigger className="h-8 flex-1"><SelectValue placeholder="Add skill…" /></SelectTrigger>
                    <SelectContent>{skillCat.data?.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button size="sm" disabled={!skillId} onClick={() => attachSkill.mutate()}>Add</Button>
                </div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Certifications</p>
                <div className="mb-1.5">
                  {vol.data?.certs.length ? vol.data.certs.map((cc) => (
                    <p key={cc.id} className="text-sm">{cc.name} <Badge variant={cc.status === "active" ? "success" : "muted"}>{cc.status}</Badge></p>
                  )) : <p className="text-sm text-muted-foreground">None</p>}
                </div>
                <div className="mb-3 flex gap-1">
                  <Select value={certId} onValueChange={setCertId}>
                    <SelectTrigger className="h-8 flex-1"><SelectValue placeholder="Issue cert…" /></SelectTrigger>
                    <SelectContent>{certCat.data?.map((cc) => <SelectItem key={cc.id} value={cc.id}>{cc.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button size="sm" disabled={!certId} onClick={() => issueCert.mutate()}>Issue</Button>
                </div>
                <div className="flex gap-1">
                  <Input className="h-8" value={hoursVal} onChange={(e) => setHoursVal(e.target.value)} placeholder="Log hours" />
                  <Button size="sm" disabled={!hoursVal} onClick={() => logHours.mutate()}>Log</Button>
                </div>
              </Panel>

              <ContactVolunteerProfile contactId={id} />

              <Panel title="Send email">
                <div className="flex gap-1">
                  <Select value={emailTpl} onValueChange={setEmailTpl}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Choose template…" /></SelectTrigger>
                    <SelectContent>{templates.data?.filter((t) => t.channel === "email").map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button disabled={!emailTpl || sendEmail.isPending} onClick={() => sendEmail.mutate()}>Send</Button>
                </div>
              </Panel>

              <AIPanel contactId={id} />

              <CommunityPanel contactId={id} />

              <ContactTasks contactId={id} />

              <ContactCases contactId={id} />

              <ContactPreferences contactId={id} />

              <ContactRelationships contactId={id} />
            </section>

            <section className="space-y-6 lg:col-span-2">
              {givingSeries.length > 1 && (
                <Panel title="Giving over time">
                  <AreaMini height={180} xKey="month" yKey="dollars" fmt={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`} data={givingSeries} />
                </Panel>
              )}

              <Panel title="Notes">
                <div className="mb-3 flex gap-2">
                  <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" />
                  <Button disabled={!note || addNote.isPending} onClick={() => addNote.mutate()}>Add</Button>
                </div>
                {notes.data?.length ? (
                  <ul className="space-y-2">
                    {notes.data.map((n) => (
                      <li key={n.id} className="rounded-md bg-muted/40 px-3 py-2 text-sm">
                        <p>{n.body}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No notes yet</p>}
              </Panel>

              <Panel title={`Giving · ${money(givingTotal)} lifetime`}>
                <div className="mb-3 flex flex-wrap items-end gap-2">
                  <div><label className="mb-1 block text-xs text-muted-foreground">Amount</label>
                    <Input className="w-24" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50.00" /></div>
                  <div><label className="mb-1 block text-xs text-muted-foreground">Fund</label>
                    <Select value={fundId} onValueChange={setFundId}><SelectTrigger className="w-40"><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>{funds.data?.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></div>
                  <div><label className="mb-1 block text-xs text-muted-foreground">Method</label>
                    <Select value={method} onValueChange={setMethod}><SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="cash">Cash</SelectItem><SelectItem value="check">Check</SelectItem><SelectItem value="card">Card</SelectItem></SelectContent></Select></div>
                  <Button disabled={!amount || addDonation.isPending} onClick={() => addDonation.mutate()}>Record gift</Button>
                </div>
                {giving.data?.length ? (
                  <div className="divide-y">
                    {giving.data.map((o) => (
                      <Link key={o.id} to={`/orders/${o.id}`} className="flex items-center justify-between py-2 text-sm hover:bg-muted/40">
                        <span className="font-medium">{money(o.total_cents, o.currency)}</span>
                        <span className="text-muted-foreground">{o.payments?.[0]?.method ?? "—"}</span>
                        <Badge variant={giftStatus[o.status] ?? "muted"} dot>{o.status.replace("_", " ")}</Badge>
                        <span className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString()}</span>
                      </Link>
                    ))}
                  </div>
                ) : <p className="text-sm text-muted-foreground">No gifts yet</p>}
              </Panel>

              <ContactReceipts contactId={id} />

              <Panel title="Activity timeline">
                <div className="mb-3 flex gap-1">
                  <Select value={logType} onValueChange={setLogType}>
                    <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                    <SelectContent>{["call", "meeting", "email", "note"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input value={logSubject} onChange={(e) => setLogSubject(e.target.value)} placeholder="Log an interaction…"
                    onKeyDown={(e) => e.key === "Enter" && logSubject && logActivity.mutate()} />
                  <Button disabled={!logSubject || logActivity.isPending} onClick={() => logActivity.mutate()}>Log</Button>
                </div>
                <ContactTimeline
                  gifts={giving.data ?? []}
                  memberships={memberships.data ?? []}
                  notes={notes.data ?? []}
                  activities={acts.data ?? []}
                  registrations={regs.data ?? []}
                  emails={emails.data ?? []}
                  sms={sms.data ?? []}
                  tasks={ctasks.data ?? []}
                  history={history.data ?? []}
                />
              </Panel>
            </section>
          </div>
        </>
      )}
    </Layout>
  );
}
