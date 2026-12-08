import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Trash2, Calendar, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money, type EventItem } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { ImageGalleryEditor } from "@/components/ImageGalleryEditor";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "@/lib/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { RegFormEditor } from "@/components/RegFormEditor";
import { SessionsEditor } from "@/components/SessionsEditor";
import { VolunteerNeedsEditor } from "@/components/VolunteerNeedsEditor";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

const regStatus: Record<string, "success" | "warning" | "muted"> = {
  attended: "success", registered: "warning", waitlisted: "warning", cancelled: "muted", no_show: "muted",
};
const DEFAULT_EVENT_TYPES = ["adoption", "clinic", "class", "fundraiser", "social", "volunteer_day", "event", "other"];
const EVENT_STATUSES = ["draft", "active", "cancelled", "completed"];
const prettyType = (t: string) => t.replace(/_/g, " ");
const toLocalInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso); const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent>{children}</CardContent></Card>;
}

function EventEditForm({ e }: { e: EventItem }) {
  const qc = useQueryClient();
  const orgSettings = useQuery({ queryKey: ["org-settings"], queryFn: api.admin.orgSettings });
  const allTags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const eventTagOptions = (allTags.data ?? []).filter((t) => t.used_for === "event");
  const [title, setTitle] = useState(e.title);
  const [desc, setDesc] = useState(e.description ?? "");
  const [type, setType] = useState(e.event_type ?? "");
  const [status, setStatus] = useState(e.status);
  const [location, setLocation] = useState(e.location ?? "");
  const [capacity, setCapacity] = useState(String(e.capacity ?? 0));
  const [start, setStart] = useState(toLocalInput(e.start_at));
  const [end, setEnd] = useState(toLocalInput(e.end_at));
  const [waitlist, setWaitlist] = useState(e.has_waitlist ?? true);
  const [images, setImages] = useState<string[]>(e.images ?? (e.image_url ? [e.image_url] : []));
  const [tagIds, setTagIds] = useState<string[]>((e.tags ?? []).map((t) => t.id));
  const toggleTag = (id: string) => setTagIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  const typeOptions = orgSettings.data?.event_types?.length ? orgSettings.data.event_types : DEFAULT_EVENT_TYPES;
  const save = useMutation({
    mutationFn: () => api.events.update(e.id, {
      title, slug: e.slug, description: desc || undefined, event_type: type || undefined, status,
      location: location || undefined, capacity: parseInt(capacity || "0", 10), has_waitlist: waitlist,
      images, tag_ids: tagIds,
      start_at: start ? new Date(start).toISOString() : undefined,
      end_at: end ? new Date(end).toISOString() : undefined,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event", e.id] }); qc.invalidateQueries({ queryKey: ["events"] }); toast.success("Event saved"); },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(ev) => setTitle(ev.target.value)} /></div>
      <div className="space-y-1.5"><Label>Description</Label><Textarea rows={3} value={desc} onChange={(ev) => setDesc(ev.target.value)} placeholder="What is this event about?" /></div>
      <div className="space-y-1.5">
        <Label>Event images</Label>
        <ImageGalleryEditor value={images} onChange={setImages} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Type</Label>
          <Select value={type} onValueChange={setType}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
            <SelectContent>{typeOptions.map((t) => <SelectItem key={t} value={t} className="capitalize">{prettyType(t)}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label>Status</Label>
          <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{EVENT_STATUSES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent></Select></div>
      </div>
      <div className="space-y-1.5">
        <Label>Tags</Label>
        {eventTagOptions.length === 0 ? (
          <p className="text-xs text-muted-foreground">No event tags yet. Create tags with “Event” usage in Settings → Catalogs.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {eventTagOptions.map((t) => {
              const on = tagIds.includes(t.id);
              return (
                <button key={t.id} type="button" onClick={() => toggleTag(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${on ? "border-transparent text-white" : "border-input bg-background text-muted-foreground hover:bg-muted"}`}
                  style={on ? { background: t.color ?? "#8b5cf6" } : undefined}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: on ? "rgba(255,255,255,0.9)" : (t.color ?? "#8b5cf6") }} />
                  {t.label}
                  {on && <X className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Starts</Label><Input type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} /></div>
        <div className="space-y-1.5"><Label>Ends</Label><Input type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Location</Label><Input value={location} onChange={(ev) => setLocation(ev.target.value)} /></div>
        <div className="space-y-1.5"><Label>Capacity</Label><Input type="number" value={capacity} onChange={(ev) => setCapacity(ev.target.value)} /></div>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={waitlist} onChange={(ev) => setWaitlist(ev.target.checked)} /> Allow waitlist when full</label>
      <Button className="w-full" disabled={save.isPending || !title} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</Button>
    </div>
  );
}

export function EventDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const event = useQuery({ queryKey: ["event", id], queryFn: () => api.events.get(id) });
  const delEvent = useMutation({
    mutationFn: () => api.events.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["events"] }); toast.success("Event deleted"); navigate("/events"); },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });
  const participants = useQuery({ queryKey: ["participants", id], queryFn: () => api.events.participants(id) });

  const [priceLabel, setPriceLabel] = useState("");
  const [priceAmt, setPriceAmt] = useState("");
  const addPrice = useMutation({
    mutationFn: () => api.events.addPrice(id, priceLabel, Math.round(parseFloat(priceAmt || "0") * 100)),
    onSuccess: () => { setPriceLabel(""); setPriceAmt(""); qc.invalidateQueries({ queryKey: ["event", id] }); toast.success("Price added"); },
  });

  const [q, setQ] = useState("");
  const search = useQuery({ queryKey: ["csearch", q], queryFn: () => api.contacts.search(q), enabled: q.length > 1 });
  const [priceId, setPriceId] = useState("");
  const register = useMutation({
    mutationFn: (contactId: string) => api.events.register(id, contactId, priceId || undefined),
    onSuccess: () => { setQ(""); qc.invalidateQueries({ queryKey: ["participants", id] }); qc.invalidateQueries({ queryKey: ["event", id] }); toast.success("Registered"); },
  });
  const checkin = useMutation({ mutationFn: (regId: string) => api.events.checkin(regId), onSuccess: () => { qc.invalidateQueries({ queryKey: ["participants", id] }); toast.success("Checked in"); } });

  const e = event.data;
  const fieldLabels: Record<string, string> = Object.fromEntries((e?.config?.registration_fields ?? []).map((f) => [f.id, String(f.props?.label ?? f.id)]));
  const sessionLabel = (oid?: string) => {
    const s = (e?.occurrences ?? []).find((o) => o.id === oid);
    return s ? new Date(s.start_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "a session";
  };
  return (
    <DetailShell backTo="/events" backLabel="Events" loading={event.isLoading}
      title={e?.title ?? "Event"}
      badge={e ? { label: e.status, variant: e.status === "active" ? "success" : "muted" } : undefined}
      subtitle={e && <span className="capitalize">{e.event_type ?? "event"} · {e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""} registered{e.start_at ? ` · ${new Date(e.start_at).toLocaleDateString()}` : ""}</span>}
      actions={e && <Button variant="destructive" size="sm" onClick={() => { if (confirm(`Delete "${e.title}"? This removes its registrations.`)) delEvent.mutate(); }} disabled={delEvent.isPending}><Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete</Button>}
    >
      {e && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-1">
            <Panel title="Event details"><EventEditForm e={e} /></Panel>

            <Panel title="Ticket tiers">
              {e.prices?.length ? (
                <ul className="mb-3 space-y-1 text-sm">
                  {e.prices.map((p) => <li key={p.id} className="flex justify-between"><span>{p.label}</span><span className="font-medium">{money(p.amount_cents, p.currency)}</span></li>)}
                </ul>
              ) : <p className="mb-3 text-sm text-muted-foreground">Free event (no prices)</p>}
              <div className="flex gap-2">
                <Input value={priceLabel} onChange={(ev) => setPriceLabel(ev.target.value)} placeholder="Label" />
                <Input className="w-20" value={priceAmt} onChange={(ev) => setPriceAmt(ev.target.value)} placeholder="$" />
                <Button disabled={!priceLabel || addPrice.isPending} onClick={() => addPrice.mutate()}>Add</Button>
              </div>
            </Panel>

            <Panel title="Sessions"><SessionsEditor event={e} /></Panel>

            <Panel title="Registration form"><RegFormEditor event={e} /></Panel>

            <Panel title="Volunteer needs"><VolunteerNeedsEditor event={e} /></Panel>

            <Panel title="Public registration">
              <p className="mb-2 text-sm text-muted-foreground">Share this link — anyone can register, no login needed.</p>
              <div className="flex gap-2">
                <Input readOnly value={`${window.location.origin}/e/${e.slug}`} className="font-mono text-xs" onFocus={(ev) => ev.currentTarget.select()} />
                <Button variant="outline" onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/e/${e.slug}`); toast.success("Link copied"); }}>Copy</Button>
              </div>
              <a href={`/e/${e.slug}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-primary hover:underline">Open registration page ↗</a>
              <div className="mt-3">
                <Label className="text-xs text-muted-foreground">Embed on your site</Label>
                <code className="mt-1 block overflow-x-auto whitespace-pre rounded bg-foreground/90 p-2 text-[11px] text-background">{`<div id="evt"></div>\n<script src="${API_URL}/embed/chonk-embed.js"></script>\n<script>Chonk.mountEventSignup('#evt',{apiUrl:'${API_URL}',slug:'${e.slug}'})</script>`}</code>
                <Button variant="ghost" size="sm" className="mt-1" onClick={() => { navigator.clipboard.writeText(`<div id="evt"></div>\n<script src="${API_URL}/embed/chonk-embed.js"></script>\n<script>Chonk.mountEventSignup('#evt',{apiUrl:'${API_URL}',slug:'${e.slug}'})</script>`); toast.success("Snippet copied"); }}>Copy snippet</Button>
              </div>
            </Panel>

            <Panel title="Register a contact">
              {e.prices && e.prices.length > 0 && (
                <Select value={priceId} onValueChange={setPriceId}>
                  <SelectTrigger className="mb-2"><SelectValue placeholder="Free / no price" /></SelectTrigger>
                  <SelectContent>{e.prices.map((p) => <SelectItem key={p.id} value={p.id}>{p.label} — {money(p.amount_cents)}</SelectItem>)}</SelectContent>
                </Select>
              )}
              <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search contacts…" />
              {q.length > 1 && (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm">
                  {search.data?.contacts.map((c) => (
                    <li key={c.id} className="flex items-center justify-between">
                      <span>{c.display_name}</span>
                      <Button size="sm" variant="ghost" onClick={() => register.mutate(c.id)}>Register</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="lg:col-span-2">
            <Panel title={`Participants (${participants.data?.length ?? 0})`}>
              <Table>
                <TableBody>
                  {participants.data?.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px] font-medium">{initials(r.contact_name)}</AvatarFallback></Avatar>
                          <span className="font-medium">{r.contact_name}</span>
                        </div>
                        {(r.occurrence_id || (r.answers && Object.keys(r.answers).length > 0)) && (
                          <div className="mt-1 space-y-0.5 pl-9 text-xs text-muted-foreground">
                            {r.occurrence_id && <div className="flex items-center gap-1.5"><Calendar className="h-4 w-4" /> {sessionLabel(r.occurrence_id)}</div>}
                            {Object.entries(r.answers ?? {}).map(([k, v]) => (
                              <div key={k}><span className="font-medium">{fieldLabels[k] ?? k}:</span> {Array.isArray(v) ? v.join(", ") : String(v)}</div>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell><Badge variant={regStatus[r.status] ?? "muted"} dot className="capitalize">{r.status.replace("_", " ")}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{r.amount_cents > 0 ? money(r.amount_cents) : "—"}</TableCell>
                      <TableCell className="text-right">
                        {r.status !== "attended" && r.status !== "cancelled" && <Button size="sm" variant="outline" onClick={() => checkin.mutate(r.id)}>Check in</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                  {participants.data && participants.data.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">No participants yet</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </Panel>
          </div>
        </div>
      )}
    </DetailShell>
  );
}
