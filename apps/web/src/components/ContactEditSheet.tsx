import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { api, type Contact, type ContactInput } from "@/lib/api";
import { prettify } from "@/lib/status";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const STAGES = ["prospect", "donor", "member", "volunteer", "lapsed", "major_donor"];
const CHANNELS = ["email", "phone", "sms", "mail"];

type EmailRow = { address: string; is_primary?: boolean };
type PhoneRow = { number_e164: string; is_primary?: boolean };
type AddrRow = { line1?: string; line2?: string; city?: string; region?: string; postal_code?: string; country?: string };

// ContactEditSheet edits every plumbed contact field: core, comms preferences,
// emails/phones/addresses, and custom fields.
export function ContactEditSheet({ contact, open, onClose }: { contact: Contact; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const chapters = useQuery({ queryKey: ["chapters-list"], queryFn: api.chapters });
  const defs = useQuery({ queryKey: ["cf-contact"], queryFn: () => api.admin.customFields("contact") });

  const [kind, setKind] = useState(contact.kind);
  const [first, setFirst] = useState(contact.first_name ?? "");
  const [last, setLast] = useState(contact.last_name ?? "");
  const [org, setOrg] = useState(contact.org_name || (contact.kind === "household" ? contact.display_name : "") || "");
  const [stage, setStage] = useState(contact.lifecycle_stage ?? "");
  const [chapter, setChapter] = useState(contact.primary_chapter_id ?? "");
  const [channel, setChannel] = useState(contact.preferred_channel ?? "");
  const [birthDate, setBirthDate] = useState(contact.birth_date ?? "");
  const [deceased, setDeceased] = useState(!!contact.is_deceased);
  const [dne, setDne] = useState(!!contact.do_not_email);
  const [dnp, setDnp] = useState(!!contact.do_not_phone);
  const [dns, setDns] = useState(!!contact.do_not_sms);
  const [emails, setEmails] = useState<EmailRow[]>(contact.emails?.length ? contact.emails : [{ address: "", is_primary: true }]);
  const [phones, setPhones] = useState<PhoneRow[]>(contact.phones ?? []);
  const [addrs, setAddrs] = useState<AddrRow[]>(contact.addresses ?? []);
  const [custom, setCustom] = useState<Record<string, unknown>>({ ...(contact.custom ?? {}) });

  const save = useMutation({
    mutationFn: () => {
      const body: ContactInput = {
        kind,
        lifecycle_stage: stage || undefined,
        primary_chapter_id: chapter || "",
        preferred_channel: channel || undefined,
        do_not_email: dne, do_not_phone: dnp, do_not_sms: dns,
        is_deceased: deceased,
        custom,
        emails: emails.filter((e) => e.address.trim()),
        phones: phones.filter((p) => p.number_e164.trim()),
        addresses: addrs.filter((a) => (a.line1 || a.city || a.postal_code)),
      };
      if (kind === "organization" || kind === "household") {
        body.org_name = org; body.display_name = org;
      } else {
        body.first_name = first; body.last_name = last;
        body.display_name = `${first} ${last}`.trim();
        body.birth_date = birthDate;
      }
      return api.contacts.update(contact.id, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contact", contact.id] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      onClose();
      toast.success("Contact saved");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b p-5"><SheetTitle>Edit contact</SheetTitle></SheetHeader>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Type</Label>
              <Select value={kind} onValueChange={setKind}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="person">Person</SelectItem><SelectItem value="organization">Organization</SelectItem><SelectItem value="household">Household</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Lifecycle stage</Label>
              <Select value={stage} onValueChange={setStage}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{STAGES.map((s) => <SelectItem key={s} value={s}>{prettify(s)}</SelectItem>)}</SelectContent></Select></div>
          </div>

          {kind === "organization" || kind === "household" ? (
            <div className="space-y-1.5"><Label>{kind === "household" ? "Household name" : "Organization name"}</Label><Input value={org} onChange={(e) => setOrg(e.target.value)} /></div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>Birth date</Label><Input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></div>
                <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} /> Deceased</label>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Chapter</Label>
              <Select value={chapter} onValueChange={setChapter}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{(chapters.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label>Preferred channel</Label>
              <Select value={channel} onValueChange={setChannel}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{CHANNELS.map((c) => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}</SelectContent></Select></div>
          </div>

          <div className="space-y-1.5">
            <Label>Communication preferences</Label>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={dne} onChange={(e) => setDne(e.target.checked)} /> Do not email</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={dnp} onChange={(e) => setDnp(e.target.checked)} /> Do not phone</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={dns} onChange={(e) => setDns(e.target.checked)} /> Do not SMS</label>
            </div>
          </div>

          <RowEditor label="Emails" rows={emails} onChange={setEmails}
            render={(r, set) => <Input value={r.address} onChange={(e) => set({ ...r, address: e.target.value })} placeholder="name@example.org" />}
            blank={() => ({ address: "" })} />
          <RowEditor label="Phones" rows={phones} onChange={setPhones}
            render={(r, set) => <Input value={r.number_e164} onChange={(e) => set({ ...r, number_e164: e.target.value })} placeholder="+12065550100" />}
            blank={() => ({ number_e164: "" })} />
          <RowEditor label="Addresses" rows={addrs} onChange={setAddrs}
            render={(r, set) => (
              <div className="grid flex-1 grid-cols-2 gap-1.5">
                <Input className="col-span-2" value={r.line1 ?? ""} onChange={(e) => set({ ...r, line1: e.target.value })} placeholder="Street" />
                <Input className="col-span-2" value={r.line2 ?? ""} onChange={(e) => set({ ...r, line2: e.target.value })} placeholder="Apt, suite (optional)" />
                <Input value={r.city ?? ""} onChange={(e) => set({ ...r, city: e.target.value })} placeholder="City" />
                <div className="grid grid-cols-2 gap-1.5">
                  <Input value={r.region ?? ""} onChange={(e) => set({ ...r, region: e.target.value })} placeholder="WA" />
                  <Input value={r.postal_code ?? ""} onChange={(e) => set({ ...r, postal_code: e.target.value })} placeholder="ZIP" />
                </div>
                <Input value={r.country ?? ""} onChange={(e) => set({ ...r, country: e.target.value })} placeholder="Country (US)" />
              </div>
            )}
            blank={() => ({} as AddrRow)} />

          {(defs.data ?? []).filter((d) => d.is_active).length > 0 && (
            <div className="space-y-2">
              <Label>Custom fields</Label>
              {(defs.data ?? []).filter((d) => d.is_active).map((d) => (
                <div key={d.key} className="grid grid-cols-[1fr_2fr] items-center gap-2">
                  <span className="text-sm text-muted-foreground">{d.label}</span>
                  <Input value={String(custom[d.key] ?? "")} onChange={(e) => setCustom((c) => ({ ...c, [d.key]: e.target.value }))} placeholder={d.data_type} />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t p-5">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function RowEditor<T>({ label, rows, onChange, render, blank }: {
  label: string; rows: T[]; onChange: (r: T[]) => void; render: (row: T, set: (r: T) => void) => React.ReactNode; blank: () => T;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between"><Label>{label}</Label>
        <button onClick={() => onChange([...rows, blank()])} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Plus className="h-3 w-3" /> Add</button></div>
      <div className="space-y-1.5">
        {rows.map((r, i) => (
          <div key={i} className="flex items-start gap-1.5">
            {render(r, (nr) => onChange(rows.map((x, j) => (j === i ? nr : x))))}
            <button onClick={() => onChange(rows.filter((_, j) => j !== i))} className="mt-2 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
        {rows.length === 0 && <p className="text-xs text-muted-foreground">None</p>}
      </div>
    </div>
  );
}
