import { useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const regStatus: Record<string, "success" | "warning" | "muted"> = {
  attended: "success", registered: "warning", waitlisted: "warning", cancelled: "muted", no_show: "muted",
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent>{children}</CardContent></Card>;
}

export function EventDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const event = useQuery({ queryKey: ["event", id], queryFn: () => api.events.get(id) });
  const participants = useQuery({ queryKey: ["participants", id], queryFn: () => api.events.participants(id) });

  const [priceLabel, setPriceLabel] = useState("");
  const [priceAmt, setPriceAmt] = useState("");
  const addPrice = useMutation({
    mutationFn: () => api.events.addPrice(id, priceLabel, Math.round(parseFloat(priceAmt || "0") * 100)),
    onSuccess: () => { setPriceLabel(""); setPriceAmt(""); qc.invalidateQueries({ queryKey: ["event", id] }); toast.success("Price added"); },
  });

  const [q, setQ] = useState("");
  const search = useQuery({ queryKey: ["csearch", q], queryFn: () => api.contacts.search(q), enabled: q.length > 1 });
  const [priceId, setPriceId] = useState("");
  const register = useMutation({
    mutationFn: (contactId: string) => api.events.register(id, contactId, priceId || undefined),
    onSuccess: () => { setQ(""); qc.invalidateQueries({ queryKey: ["participants", id] }); qc.invalidateQueries({ queryKey: ["event", id] }); toast.success("Registered"); },
  });
  const checkin = useMutation({ mutationFn: (regId: string) => api.events.checkin(regId), onSuccess: () => { qc.invalidateQueries({ queryKey: ["participants", id] }); toast.success("Checked in"); } });

  const e = event.data;
  return (
    <DetailShell backTo="/events" backLabel="Events" loading={event.isLoading}
      title={e?.title ?? "Event"}
      badge={e ? { label: e.status, variant: e.status === "active" ? "success" : "muted" } : undefined}
      subtitle={e && <span className="capitalize">{e.event_type ?? "event"} · {e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""} registered{e.start_at ? ` · ${new Date(e.start_at).toLocaleDateString()}` : ""}</span>}
    >
      {e && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-1">
            <Panel title="Prices">
              {e.prices?.length ? (
                <ul className="mb-3 space-y-1 text-sm">
                  {e.prices.map((p) => <li key={p.id} className="flex justify-between"><span>{p.label}</span><span className="font-medium">{money(p.amount_cents, p.currency)}</span></li>)}
                </ul>
              ) : <p className="mb-3 text-sm text-muted-foreground">Free event (no prices)</p>}
              <div className="flex gap-2">
                <Input value={priceLabel} onChange={(ev) => setPriceLabel(ev.target.value)} placeholder="Label" />
                <Input className="w-20" value={priceAmt} onChange={(ev) => setPriceAmt(ev.target.value)} placeholder="$" />
                <Button disabled={!priceLabel || addPrice.isPending} onClick={() => addPrice.mutate()}>Add</Button>
              </div>
            </Panel>

            <Panel title="Register a contact">
              {e.prices && e.prices.length > 0 && (
                <Select value={priceId} onValueChange={setPriceId}>
                  <SelectTrigger className="mb-2"><SelectValue placeholder="Free / no price" /></SelectTrigger>
                  <SelectContent>{e.prices.map((p) => <SelectItem key={p.id} value={p.id}>{p.label} — {money(p.amount_cents)}</SelectItem>)}</SelectContent>
                </Select>
              )}
              <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search contacts…" />
              {q.length > 1 && (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm">
                  {search.data?.contacts.map((c) => (
                    <li key={c.id} className="flex items-center justify-between">
                      <span>{c.display_name}</span>
                      <Button size="sm" variant="ghost" onClick={() => register.mutate(c.id)}>Register</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="lg:col-span-2">
            <Panel title={`Participants (${participants.data?.length ?? 0})`}>
              <Table>
                <TableBody>
                  {participants.data?.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.contact_name}</TableCell>
                      <TableCell><Badge variant={regStatus[r.status] ?? "muted"}>{r.status.replace("_", " ")}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{r.amount_cents > 0 ? money(r.amount_cents) : "—"}</TableCell>
                      <TableCell className="text-right">
                        {r.status !== "attended" && r.status !== "cancelled" && <Button size="sm" variant="outline" onClick={() => checkin.mutate(r.id)}>Check in</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                  {participants.data && participants.data.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">No participants yet</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </Panel>
          </div>
        </div>
      )}
    </DetailShell>
  );
}
