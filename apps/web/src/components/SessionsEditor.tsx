import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { api, type EventItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";

// Manages an event's dated sessions (occurrences) for multi-day camps / class series.
export function SessionsEditor({ event }: { event: EventItem }) {
  const qc = useQueryClient();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cap, setCap] = useState("");
  const [loc, setLoc] = useState("");
  const occ = event.occurrences ?? [];
  const inval = () => qc.invalidateQueries({ queryKey: ["event", event.id] });

  const add = useMutation({
    mutationFn: () => api.events.addOccurrence(event.id, {
      start_at: new Date(start).toISOString(),
      end_at: end ? new Date(end).toISOString() : undefined,
      capacity: parseInt(cap || "0", 10),
      location: loc || undefined,
    }),
    onSuccess: () => { setStart(""); setEnd(""); setCap(""); setLoc(""); inval(); toast.success("Session added"); },
  });
  const del = useMutation({ mutationFn: (id: string) => api.events.deleteOccurrence(id), onSuccess: () => { inval(); toast.success("Session removed"); } });

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Dated sessions for multi-day events. Registrants can pick one or “all”.</p>
      {occ.length > 0 && (
        <ul className="space-y-1 text-sm">
          {occ.map((s) => (
            <li key={s.id} className="flex items-center justify-between rounded border px-2 py-1.5">
              <span>{new Date(s.start_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}{s.location ? ` · ${s.location}` : ""}{s.capacity ? ` · cap ${s.capacity}` : ""}</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => del.mutate(s.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2 rounded-lg border p-3">
        <div className="grid grid-cols-2 gap-2">
          <div><label className="text-xs text-muted-foreground">Starts</label><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Ends</label><Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Location (optional)" />
          <Input type="number" value={cap} onChange={(e) => setCap(e.target.value)} placeholder="Capacity (0 = ∞)" />
        </div>
        <Button size="sm" disabled={!start || add.isPending} onClick={() => add.mutate()}><Plus className="mr-1 h-3.5 w-3.5" /> Add session</Button>
      </div>
    </div>
  );
}
