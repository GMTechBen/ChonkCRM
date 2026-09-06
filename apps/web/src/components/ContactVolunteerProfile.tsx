import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type VolProfile } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

const EMPTY: VolProfile = { interests: "", availability: "", emergency_name: "", emergency_phone: "", waiver_signed: false };

// ContactVolunteerProfile edits the onboarding record: interests, availability,
// emergency contact, and waiver status.
export function ContactVolunteerProfile({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["vol-profile", contactId], queryFn: () => api.volunteer.profile(contactId) });
  const [form, setForm] = useState<VolProfile>(EMPTY);
  useEffect(() => { if (q.data) setForm(q.data); }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.volunteer.updateProfile(contactId, form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["vol-profile", contactId] }); toast.success("Profile saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const set = (k: keyof VolProfile, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-sm">Volunteer profile</CardTitle>
        {form.waiver_signed && <Badge variant="success" dot>Waiver signed</Badge>}
      </CardHeader>
      <CardContent className="space-y-2.5">
        <div className="space-y-1"><Label className="text-xs">Interests</Label><Input value={form.interests} onChange={(e) => set("interests", e.target.value)} placeholder="Trail work, ride leading…" /></div>
        <div className="space-y-1"><Label className="text-xs">Availability</Label><Input value={form.availability} onChange={(e) => set("availability", e.target.value)} placeholder="Weekends, evenings" /></div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1"><Label className="text-xs">Emergency contact</Label><Input value={form.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} placeholder="Name" /></div>
          <div className="space-y-1"><Label className="text-xs">Emergency phone</Label><Input value={form.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} placeholder="Phone" /></div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.waiver_signed} onChange={(e) => set("waiver_signed", e.target.checked)} /> Liability waiver signed</label>
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save profile"}</Button>
      </CardContent>
    </Card>
  );
}
