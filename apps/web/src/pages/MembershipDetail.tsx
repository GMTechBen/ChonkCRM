import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

const statusVariant: Record<string, "success" | "warning" | "muted"> = {
  current: "success", grace: "warning", lapsed: "muted", lifetime: "success",
};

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
  const m = q.data;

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
      actions={<Button onClick={() => renew.mutate()} disabled={renew.isPending}>{renew.isPending ? "Renewing…" : "Renew"}</Button>}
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
          </dl>
        </CardContent>
      </Card>
    </DetailShell>
  );
}
