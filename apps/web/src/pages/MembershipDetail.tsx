import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { api, type Membership, type MembershipInput } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted"> = {
  current: "success", grace: "warning", lapsed: "muted", lifetime: "success",
};
const STATUS_OVERRIDES = ["", "active", "grace", "expired", "cancelled", "superseded"];

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  );
}

export function MembershipDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["membership", id], queryFn: () => api.memberships.get(id) });
  const types = useQuery({ queryKey: ["membership-types"], queryFn: api.memberships.types });
  const m = q.data;
  const [editOpen, setEditOpen] = useState(false);

  const renew = useMutation({
    mutationFn: () => api.memberships.renew(id),
    onSuccess: () => { toast.success("Membership renewed"); qc.invalidateQueries({ queryKey: ["membership", id] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Renew failed"),
  });

  const fmt = (s?: string) => (s ? new Date(s).toLocaleDateString() : "—");

  return (
    <DetailShell
      backTo="/contacts"
      backLabel="Contacts"
      loading={q.isLoading}
      title={m ? `${m.type_name}${m.tier ? ` · ${m.tier}` : ""}` : "Membership"}
      badge={m ? { label: m.status, variant: statusVariant[m.status] ?? "secondary" } : undefined}
      subtitle={m && <Link to={`/contacts/${m.contact_id}`} className="text-primary hover:underline">view member</Link>}
      actions={m && (
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>
          <Button onClick={() => renew.mutate()} disabled={renew.isPending}>{renew.isPending ? "Renewing…" : "Renew"}</Button>
        </div>
      )}
    >
      <Card className="max-w-2xl">
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3">
            <Field label="Type" value={m?.type_name ?? "—"} />
            <Field label="Tier" value={m?.tier ?? "—"} />
            <Field label="Status" value={<span className="capitalize">{m?.status ?? "—"}</span>} />
            <Field label="Joined" value={fmt(m?.join_date)} />
            <Field label="Started" value={fmt(m?.start_date)} />
            <Field label="Expires" value={fmt(m?.end_date)} />
            <Field label="Auto-renew" value={m?.auto_renew ? "Yes" : "No"} />
            <Field label="Source" value={m?.source ?? "—"} />
          </dl>
        </CardContent>
      </Card>

      {m && editOpen && <EditSheet key={m.id} membership={m} typeOptions={types.data ?? []} onClose={() => setEditOpen(false)} />}
    </DetailShell>
  );
}

function EditSheet({ membership: m, typeOptions, onClose }: {
  membership: Membership;
  typeOptions: { id: string; name: string; tier?: string }[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const iso = (s?: string) => (s ? new Date(s).toISOString().slice(0, 10) : "");
  const [typeId, setTypeId] = useState(m.type_id ?? "");
  const [status, setStatus] = useState("");
  const [autoRenew, setAutoRenew] = useState(m.auto_renew);
  const [startDate, setStartDate] = useState(iso(m.start_date));
  const [endDate, setEndDate] = useState(iso(m.end_date));

  const save = useMutation({
    mutationFn: () => {
      const body: MembershipInput = { auto_renew: autoRenew, status_override: status };
      if (typeId && typeId !== m.type_id) body.type_id = typeId;
      if (startDate) body.start_date = new Date(startDate).toISOString();
      if (endDate) body.end_date = new Date(endDate).toISOString();
      return api.memberships.update(m.id, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["membership", m.id] });
      qc.invalidateQueries({ queryKey: ["memberships", m.contact_id] });
      onClose();
      toast.success("Membership saved");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5"><SheetTitle>Edit membership</SheetTitle></SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="space-y-1.5"><Label>Tier / type</Label>
            <Select value={typeId} onValueChange={setTypeId}><SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>{typeOptions.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}{t.tier ? ` · ${t.tier}` : ""}</SelectItem>)}</SelectContent></Select>
            <p className="text-xs text-muted-foreground">Changing the tier switches this record in place (no charge).</p>
          </div>
          <div className="space-y-1.5"><Label>Status override</Label>
            <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue placeholder="Auto (from dates)" /></SelectTrigger>
              <SelectContent>{STATUS_OVERRIDES.map((s) => <SelectItem key={s || "auto"} value={s} className="capitalize">{s || "Auto (from dates)"}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Start date</Label><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Expires</Label><Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} /> Auto-renew</label>
        </div>
        <div className="flex justify-end gap-2 border-t p-5">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
