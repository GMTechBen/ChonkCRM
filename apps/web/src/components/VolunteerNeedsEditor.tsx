import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Users } from "lucide-react";
import { api, type EventItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const OPP_TYPES = ["trail_day", "camp", "education", "event", "other"];

// Manages the volunteer opportunities linked to an event ("this event needs
// volunteers"). Lists each linked opportunity with its shifts, and lets staff
// create a new opportunity (pre-attached to this event) and add shifts to it.
// Reuses the standard volunteer create-opportunity + add-shift endpoints.
export function VolunteerNeedsEditor({ event }: { event: EventItem }) {
  const qc = useQueryClient();
  const opps = useQuery({
    queryKey: ["event-volunteer-opps", event.id],
    queryFn: () => api.volunteer.opportunities(event.id),
  });
  const inval = () => qc.invalidateQueries({ queryKey: ["event-volunteer-opps", event.id] });

  const [title, setTitle] = useState("");
  const [type, setType] = useState("event");
  const [location, setLocation] = useState(event.location ?? "");
  const [needed, setNeeded] = useState("");

  const create = useMutation({
    mutationFn: () =>
      api.volunteer.createOpportunity({
        title,
        type,
        location: location || undefined,
        needed_count: needed ? parseInt(needed, 10) : undefined,
        event_id: event.id,
      }),
    onSuccess: () => { setTitle(""); setNeeded(""); inval(); toast.success("Volunteer need added"); },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.volunteer.deleteOpportunity(id),
    onSuccess: () => { inval(); toast.success("Removed"); },
  });

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Volunteer opportunities this event needs filled. They appear on the public event page under “Help make this happen”.
      </p>

      {opps.data?.map((o) => (
        <OpportunityRow key={o.id} opportunityId={o.id} onDelete={() => del.mutate(o.id)} />
      ))}
      {opps.data && opps.data.length === 0 && (
        <p className="text-sm text-muted-foreground">No volunteer needs yet.</p>
      )}

      <div className="space-y-2 rounded-lg border p-3">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Course marshals" />
        <div className="grid grid-cols-2 gap-2">
          <Select value={type} onValueChange={setType}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{OPP_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
          </Select>
          <Input type="number" value={needed} onChange={(e) => setNeeded(e.target.value)} placeholder="# needed" />
        </div>
        <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location (optional)" />
        <Button size="sm" disabled={!title || create.isPending} onClick={() => create.mutate()}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add volunteer need
        </Button>
      </div>
    </div>
  );
}

// One linked opportunity: shows its shifts (date/time + spots) and an inline
// add-shift form. Fetched individually so shifts come along.
function OpportunityRow({ opportunityId, onDelete }: { opportunityId: string; onDelete: () => void }) {
  const qc = useQueryClient();
  const det = useQuery({ queryKey: ["opportunity", opportunityId], queryFn: () => api.volunteer.getOpportunity(opportunityId) });
  const o = det.data;

  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cap, setCap] = useState("");

  const addShift = useMutation({
    mutationFn: () =>
      api.volunteer.addShift(opportunityId, {
        start_at: new Date(start).toISOString(),
        end_at: end ? new Date(end).toISOString() : undefined,
        capacity: cap ? parseInt(cap, 10) : undefined,
      }),
    onSuccess: () => {
      setStart(""); setEnd(""); setCap("");
      qc.invalidateQueries({ queryKey: ["opportunity", opportunityId] });
      toast.success("Shift added");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed"),
  });

  if (!o) return null;
  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{o.title}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="capitalize">{o.type.replace(/_/g, " ")}</span>
            {o.location ? ` · ${o.location}` : ""}
            {o.needed_count ? <><span>·</span><Users className="h-3 w-3" />{o.needed_count} needed</> : null}
          </p>
        </div>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>

      {o.shifts.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {o.shifts.map((sh) => (
            <li key={sh.id} className="flex justify-between rounded border px-2 py-1 text-xs">
              <span>{new Date(sh.start_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}{sh.role_name ? ` · ${sh.role_name}` : ""}</span>
              <span className="text-muted-foreground">{sh.signup_count}{sh.capacity ? ` / ${sh.capacity}` : ""} signed up</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 space-y-2 rounded border bg-muted/20 p-2">
        <div className="grid grid-cols-2 gap-2">
          <div><label className="text-xs text-muted-foreground">Starts</label><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Ends</label><Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <div className="flex gap-2">
          <Input type="number" value={cap} onChange={(e) => setCap(e.target.value)} placeholder="Capacity (0 = ∞)" />
          <Button size="sm" disabled={!start || addShift.isPending} onClick={() => addShift.mutate()}><Plus className="mr-1 h-3.5 w-3.5" /> Shift</Button>
        </div>
      </div>
    </div>
  );
}
