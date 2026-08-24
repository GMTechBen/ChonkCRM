import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function CampaignDetail() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["campaign", id], queryFn: () => api.fundraising.getCampaign(id) });
  const d = q.data;
  const c = d?.campaign;
  const pct = c && c.goal_cents > 0 ? Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100)) : 0;

  return (
    <DetailShell
      backTo="/fundraising"
      backLabel="Fundraising"
      loading={q.isLoading}
      title={c?.name ?? "Campaign"}
      badge={c ? { label: c.status, variant: c.status === "active" ? "success" : "muted" } : undefined}
      subtitle={d && <span>{d.donor_count} donors · {d.gift_count} gifts</span>}
    >
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader><CardTitle>Progress</CardTitle></CardHeader>
          <CardContent>
            {c && (
              <>
                <div className="text-3xl font-semibold">{money(c.raised_cents)}</div>
                <p className="text-sm text-muted-foreground">of {money(c.goal_cents)} goal</p>
                <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{pct}% raised</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Top donors</CardTitle>
            <CardDescription>Largest supporters of this campaign</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Donor</TableHead><TableHead className="text-right">Gifts</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(d?.top_donors ?? []).map((donor) => (
                  <TableRow key={donor.contact_id}>
                    <TableCell>
                      <Link to={`/contacts/${donor.contact_id}`} className="font-medium text-primary hover:underline">
                        {donor.display_name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">{donor.gifts}</TableCell>
                    <TableCell className="text-right font-medium">{money(donor.cents)}</TableCell>
                  </TableRow>
                ))}
                {(d?.top_donors?.length ?? 0) === 0 && (
                  <TableRow><TableCell colSpan={3} className="text-muted-foreground">No gifts yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}
