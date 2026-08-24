import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { BarMini } from "@/components/charts";
import { toast } from "@/components/ui/sonner";

export function CampaignDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["campaign", id], queryFn: () => api.fundraising.getCampaign(id) });
  const d = q.data;
  const c = d?.campaign;
  const pct = c && c.goal_cents > 0 ? Math.min(100, Math.round((c.raised_cents / c.goal_cents) * 100)) : 0;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [goal, setGoal] = useState("");
  useEffect(() => {
    if (c) { setName(c.name); setDesc(c.description ?? ""); setGoal(String(c.goal_cents / 100)); }
  }, [c]);
  const saveEdit = useMutation({
    mutationFn: () => api.fundraising.updateCampaign(id, {
      name, description: desc, goal_cents: Math.round(parseFloat(goal || "0") * 100),
    }),
    onSuccess: () => { toast.success("Campaign saved"); setOpen(false); qc.invalidateQueries({ queryKey: ["campaign", id] }); qc.invalidateQueries({ queryKey: ["campaigns"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  return (
    <DetailShell
      backTo="/fundraising"
      backLabel="Fundraising"
      loading={q.isLoading}
      title={c?.name ?? "Campaign"}
      badge={c ? { label: c.status, variant: c.status === "active" ? "success" : "muted" } : undefined}
      subtitle={d && <span>{d.donor_count} donors · {d.gift_count} gifts</span>}
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button variant="outline"><Pencil className="h-4 w-4" /> Edit</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit campaign</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Goal ($)</Label><Input type="number" value={goal} onChange={(e) => setGoal(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Description</Label><Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
            </div>
            <DialogFooter><Button onClick={() => saveEdit.mutate()} disabled={saveEdit.isPending}>Save</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      }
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
            {(d?.top_donors?.length ?? 0) > 0 && (
              <div className="mb-4">
                <BarMini height={160} horizontal xKey="name" yKey="dollars" fmt={(v) => money(v * 100)}
                  data={(d?.top_donors ?? []).slice(0, 6).map((x) => ({ name: x.display_name, dollars: x.cents / 100 }))} />
              </div>
            )}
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
