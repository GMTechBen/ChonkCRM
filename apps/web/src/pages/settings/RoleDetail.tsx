import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/components/ui/sonner";

export function RoleDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useQuery({ queryKey: ["admin-role", id], queryFn: () => api.admin.getRole(id) });
  const perms = useQuery({ queryKey: ["permissions"], queryFn: api.admin.permissions });

  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => { if (role.data) { setName(role.data.name); setDesc(role.data.description); setSel(new Set(role.data.permissions)); } }, [role.data]);

  // Group permission keys by module; keep "*" / "admin" in a Special group.
  const groups = useMemo(() => {
    const all = (perms.data ?? []).map((p) => p.key);
    const g: Record<string, string[]> = {};
    for (const k of all) {
      const mod = k.includes(".") ? k.split(".")[0] : "Special";
      (g[mod] ||= []).push(k);
    }
    return Object.entries(g).sort((a, b) => (a[0] === "Special" ? 1 : b[0] === "Special" ? -1 : a[0].localeCompare(b[0])));
  }, [perms.data]);

  const toggle = (k: string) => setSel((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const save = useMutation({
    mutationFn: () => api.admin.updateRole(id, { name, description: desc, permissions: [...sel] }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["admin-role", id] }); qc.invalidateQueries({ queryKey: ["admin-roles"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const del = useMutation({
    mutationFn: () => api.admin.deleteRole(id),
    onSuccess: () => { toast.success("Role deleted"); navigate("/settings?tab=roles"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const r = role.data;
  const superuser = sel.has("*");
  return (
    <DetailShell backTo="/settings?tab=roles" backLabel="Roles" title={r?.name || "Role"}
      subtitle={`${r?.member_count ?? 0} member${r?.member_count === 1 ? "" : "s"}`}
      badge={r?.is_system ? { label: "system", variant: "secondary" } : undefined}
      actions={<Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>}
      loading={role.isLoading}>
      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} disabled={r?.is_system} /></div>
            <div><Label>Description</Label><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Permissions</CardTitle></CardHeader>
          <CardContent>
            {superuser && <p className="mb-3 rounded-md border bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">This role has <code>*</code> — full superuser access. Individual permissions below are ignored while <code>*</code> is granted.</p>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {groups.map(([mod, keys]) => (
                <div key={mod}>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{mod}</p>
                  <div className="space-y-1">
                    {keys.map((k) => (
                      <label key={k} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={sel.has(k)} onCheckedChange={() => toggle(k)} />
                        <span className="font-mono text-xs">{k.includes(".") ? k.split(".")[1] : k}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {!r?.is_system && (
          <Button variant="outline" className="text-destructive" onClick={() => { if (confirm("Delete this role? Users lose it.")) del.mutate(); }}><Trash2 className="h-4 w-4" /> Delete role</Button>
        )}
      </div>
    </DetailShell>
  );
}
