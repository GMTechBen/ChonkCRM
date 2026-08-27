import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, Play, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";

export function ConnectorDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const conn = useQuery({ queryKey: ["admin-connector", id], queryFn: () => api.admin.getConnector(id) });

  const [name, setName] = useState("");
  const [active, setActive] = useState(true);
  const [configText, setConfigText] = useState("{}");
  const [configErr, setConfigErr] = useState("");
  useEffect(() => { if (conn.data) { setName(conn.data.name); setActive(conn.data.is_active); setConfigText(JSON.stringify(conn.data.config ?? {}, null, 2)); } }, [conn.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-connector", id] });
  const save = useMutation({
    mutationFn: () => {
      let cfg: Record<string, unknown> = {};
      try { cfg = JSON.parse(configText || "{}"); setConfigErr(""); } catch { setConfigErr("Config is not valid JSON"); throw new Error("Config is not valid JSON"); }
      return api.admin.updateConnector(id, { name, config: cfg, is_active: active });
    },
    onSuccess: () => { toast.success("Saved"); refresh(); qc.invalidateQueries({ queryKey: ["admin-connectors"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const run = useMutation({ mutationFn: () => api.admin.runConnector(id), onSuccess: (r) => { toast.success(r.detail || "Ran"); refresh(); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Run failed") });
  const del = useMutation({ mutationFn: () => api.admin.deleteConnector(id), onSuccess: () => { toast.success("Connector deleted"); navigate("/settings?tab=connectors"); } });

  const c = conn.data;
  return (
    <DetailShell backTo="/settings?tab=connectors" backLabel="Connectors" title={c?.name || "Connector"}
      subtitle={c?.kind} badge={c ? { label: c.is_active ? "Active" : "Off", variant: c.is_active ? "success" : "muted" } : undefined}
      actions={<div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => run.mutate()} disabled={run.isPending}><Play className="h-4 w-4" /> Run now</Button><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button></div>}
      loading={conn.isLoading}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Configuration</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onCheckedChange={(v) => setActive(!!v)} /> Active</label>
            <div><Label>Config (JSON)</Label><Textarea rows={8} className="font-mono text-xs" value={configText} onChange={(e) => setConfigText(e.target.value)} />{configErr && <p className="mt-1 text-xs text-destructive">{configErr}</p>}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Run history</CardTitle><CardDescription>Last 20 runs</CardDescription></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Status</TableHead><TableHead>Detail</TableHead><TableHead className="text-right">When</TableHead></TableRow></TableHeader>
              <TableBody>
                {(c?.runs ?? []).map((r, i) => (
                  <TableRow key={i}><TableCell><Badge variant={r.status === "success" ? "success" : "destructive"}>{r.status}</Badge></TableCell><TableCell className="max-w-xs truncate text-muted-foreground">{r.detail || "—"}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{new Date(r.at).toLocaleString()}</TableCell></TableRow>
                ))}
                {(c?.runs?.length ?? 0) === 0 && <TableRow><TableCell colSpan={3} className="py-8 text-center text-muted-foreground">No runs yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
      <Button variant="outline" className="mt-4 text-destructive" onClick={() => { if (confirm("Delete this connector?")) del.mutate(); }}><Trash2 className="h-4 w-4" /> Delete connector</Button>
    </DetailShell>
  );
}
