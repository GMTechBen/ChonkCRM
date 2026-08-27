import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";

export function WebhookDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const wh = useQuery({ queryKey: ["admin-webhook", id], queryFn: () => api.admin.getWebhook(id) });
  const deliveries = useQuery({ queryKey: ["webhook-deliveries", id], queryFn: () => api.admin.webhookDeliveries(id) });

  const [url, setUrl] = useState("");
  const [events, setEvents] = useState("");
  const [active, setActive] = useState(true);
  useEffect(() => { if (wh.data) { setUrl(wh.data.url); setEvents(wh.data.events.join(", ")); setActive(wh.data.is_active); } }, [wh.data]);

  const save = useMutation({
    mutationFn: () => api.admin.updateWebhook(id, { url, events: events.split(",").map((s) => s.trim()).filter(Boolean), is_active: active }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["admin-webhook", id] }); qc.invalidateQueries({ queryKey: ["admin-webhooks"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const w = wh.data;
  return (
    <DetailShell backTo="/settings?tab=webhooks" backLabel="Webhooks" title="Webhook"
      subtitle={w?.url} badge={w ? { label: w.is_active ? "Active" : "Off", variant: w.is_active ? "success" : "muted" } : undefined}
      actions={<Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>}
      loading={wh.isLoading}>
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Configuration</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div><Label>Endpoint URL</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} /></div>
            <div><Label>Events (comma-separated, <code>*</code> = all)</Label><Input value={events} onChange={(e) => setEvents(e.target.value)} placeholder="donation.completed, contact.created" /></div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onCheckedChange={(v) => setActive(!!v)} /> Active</label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Recent deliveries</CardTitle><CardDescription>Last 50 attempts</CardDescription></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Attempts</TableHead><TableHead className="text-right">HTTP</TableHead></TableRow></TableHeader>
              <TableBody>
                {(deliveries.data ?? []).map((d, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs">{d.event}</TableCell>
                    <TableCell><Badge variant={d.status === "delivered" ? "success" : d.status === "failed" ? "destructive" : "muted"}>{d.status}</Badge></TableCell>
                    <TableCell className="text-right">{d.attempts}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{d.response_code ?? "—"}</TableCell>
                  </TableRow>
                ))}
                {(deliveries.data?.length ?? 0) === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No deliveries yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}
