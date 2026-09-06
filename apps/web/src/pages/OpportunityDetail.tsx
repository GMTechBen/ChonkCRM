import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Check, Trash2 } from "lucide-react";
import { api, type ShiftView } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ContactPicker } from "@/components/ContactPicker";
import { toast } from "@/components/ui/sonner";

export function OpportunityDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["opportunity", id], queryFn: () => api.volunteer.getOpportunity(id) });
  const o = q.data;
  const inv = () => qc.invalidateQueries({ queryKey: ["opportunity", id] });
  const del = useMutation({
    mutationFn: () => api.volunteer.deleteOpportunity(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["opportunities"] }); toast.success("Opportunity deleted"); navigate("/volunteers"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const [start, setStart] = useState("");
  const [capacity, setCapacity] = useState("10");
  const [shiftOpen, setShiftOpen] = useState(false);
  const addShift = useMutation({
    mutationFn: () => api.volunteer.addShift(id, { start_at: new Date(start).toISOString(), capacity: parseInt(capacity || "0", 10) }),
    onSuccess: () => { setShiftOpen(false); setStart(""); inv(); toast.success("Shift added"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <DetailShell backTo="/volunteers" backLabel="Volunteers" loading={q.isLoading}
      title={o?.title ?? "Opportunity"}
      badge={o ? { label: o.type.replace("_", " "), variant: "muted" } : undefined}
      subtitle={o && <span className="capitalize">{o.location || ""}{o.needed_count ? ` · needs ${o.needed_count}` : ""}</span>}
      actions={o && (
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShiftOpen(true)}><Plus className="mr-1.5 h-4 w-4" /> Add shift</Button>
          <Button variant="destructive" onClick={() => { if (confirm(`Delete "${o.title}"?`)) del.mutate(); }} disabled={del.isPending}><Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete</Button>
        </div>
      )}
    >
      {o && (
        <div className="space-y-4">
          {o.description && <p className="max-w-2xl text-sm text-muted-foreground">{o.description}</p>}
          {o.shifts.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No shifts yet — add one to open signups.</CardContent></Card>
          ) : o.shifts.map((sh) => <ShiftCard key={sh.id} shift={sh} onChanged={inv} />)}
        </div>
      )}

      <Dialog open={shiftOpen} onOpenChange={setShiftOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add shift</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Start</Label><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Capacity</Label><Input type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></div>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setShiftOpen(false)}>Cancel</Button><Button disabled={!start || addShift.isPending} onClick={() => addShift.mutate()}>Add shift</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </DetailShell>
  );
}

function ShiftCard({ shift, onChanged }: { shift: ShiftView; onChanged: () => void }) {
  const qc = useQueryClient();
  const signups = useQuery({ queryKey: ["shift-signups", shift.id], queryFn: () => api.volunteer.shiftSignups(shift.id) });
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);
  const inv = () => { qc.invalidateQueries({ queryKey: ["shift-signups", shift.id] }); onChanged(); };
  const signup = useMutation({
    mutationFn: () => api.volunteer.signup(shift.id, contact!.id),
    onSuccess: () => { setContact(null); inv(); toast.success("Signed up"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const checkin = useMutation({
    mutationFn: (signupId: string) => api.volunteer.checkinSignup(signupId, 3),
    onSuccess: () => { inv(); toast.success("Checked in (3 hrs logged)"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const filled = signups.data?.length ?? shift.signup_count;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-sm">
          {new Date(shift.start_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
          {shift.role_name && <Badge variant="muted" className="ml-2">{shift.role_name}</Badge>}
        </CardTitle>
        <Badge variant={shift.capacity > 0 && filled >= shift.capacity ? "warning" : "muted"}>{filled}{shift.capacity > 0 ? ` / ${shift.capacity}` : ""} signed up</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-end gap-2">
          <div className="flex-1"><Label className="text-xs">Add volunteer</Label><ContactPicker value={contact} onChange={setContact} /></div>
          <Button disabled={!contact || signup.isPending} onClick={() => signup.mutate()}>Sign up</Button>
        </div>
        {(signups.data?.length ?? 0) > 0 && (
          <ul className="space-y-1.5 text-sm">
            {signups.data!.map((su) => (
              <li key={su.id} className="flex items-center gap-2">
                <Link to={`/contacts/${su.contact_id}`} className="flex-1 text-primary hover:underline">{su.contact_name}</Link>
                {su.status === "attended" ? <Badge variant="success" dot>Attended</Badge> : (
                  <Button size="sm" variant="ghost" disabled={checkin.isPending} onClick={() => checkin.mutate(su.id)}><Check className="mr-1 h-3.5 w-3.5" /> Check in</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
