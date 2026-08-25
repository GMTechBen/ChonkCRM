import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Merge, ShieldCheck } from "lucide-react";
import { api, type DupGroup } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

function DupCard({ g }: { g: DupGroup }) {
  const qc = useQueryClient();
  const [primary, setPrimary] = useState(g.contacts[0]?.id ?? "");
  const merge = useMutation({
    mutationFn: async () => {
      for (const c of g.contacts) if (c.id !== primary) await api.contacts.merge(primary, c.id);
    },
    onSuccess: () => { toast.success("Merged"); qc.invalidateQueries({ queryKey: ["duplicates"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Merge failed"),
  });
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">Matched by {g.reason}: <span className="text-muted-foreground">{g.key}</span></CardTitle>
        <Button size="sm" disabled={merge.isPending} onClick={() => merge.mutate()}><Merge className="h-4 w-4" /> Merge into selected</Button>
      </CardHeader>
      <CardContent className="space-y-1">
        {g.contacts.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm">
            <input type="radio" name={`p-${g.key}`} checked={primary === c.id} onChange={() => setPrimary(c.id)} />
            <Link to={`/contacts/${c.id}`} className="text-primary hover:underline">{c.display_name}</Link>
            {primary === c.id && <Badge variant="success">keep</Badge>}
          </label>
        ))}
      </CardContent>
    </Card>
  );
}

export function DataHealth() {
  const dups = useQuery({ queryKey: ["duplicates"], queryFn: api.contacts.duplicates });
  const groups = dups.data ?? [];
  const affected = groups.reduce((s, g) => s + g.contacts.length, 0);

  return (
    <Layout>
      <PageHeader title="Data Health" description="Find & merge duplicate contacts" />
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <KpiTile label="Duplicate groups" value={dups.isLoading ? "…" : String(groups.length)} icon={ShieldCheck} accent={groups.length ? "text-amber-600" : "text-emerald-600"} />
        <KpiTile label="Contacts affected" value={dups.isLoading ? "…" : String(affected)} icon={Merge} />
      </div>
      {groups.length === 0 && !dups.isLoading ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">✓ No duplicates found — your data is clean.</CardContent></Card>
      ) : (
        <div className="space-y-4">{groups.map((g, i) => <DupCard key={g.key + i} g={g} />)}</div>
      )}
    </Layout>
  );
}
