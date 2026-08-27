import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, KeyRound, UserX } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/components/ui/sonner";

export function UserDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useQuery({ queryKey: ["admin-user", id], queryFn: () => api.admin.getUser(id) });
  const roles = useQuery({ queryKey: ["admin-roles"], queryFn: api.admin.roles });

  const [name, setName] = useState("");
  const [active, setActive] = useState(true);
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const [pw, setPw] = useState("");

  useEffect(() => {
    if (user.data) { setName(user.data.display_name); setActive(user.data.is_active); setRoleIds(new Set(user.data.roles.map((r) => r.id))); }
  }, [user.data]);

  const save = useMutation({
    mutationFn: () => api.admin.updateUser(id, { display_name: name, is_active: active, role_ids: [...roleIds] }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["admin-user", id] }); qc.invalidateQueries({ queryKey: ["admin-users"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const setPassword = useMutation({
    mutationFn: () => api.admin.setPassword(id, pw),
    onSuccess: () => { setPw(""); toast.success("Password updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const deactivate = useMutation({
    mutationFn: () => api.admin.deactivateUser(id),
    onSuccess: () => { toast.success("User deactivated"); navigate("/settings?tab=users"); },
  });

  const u = user.data;
  const toggle = (rid: string) => setRoleIds((s) => { const n = new Set(s); n.has(rid) ? n.delete(rid) : n.add(rid); return n; });

  return (
    <DetailShell backTo="/settings?tab=users" backLabel="Users" title={u?.display_name || u?.email || "User"}
        subtitle={u?.email} badge={u ? { label: u.is_active ? "Active" : "Disabled", variant: u.is_active ? "success" : "muted" } : undefined}
        actions={<Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>}
        loading={user.isLoading}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div><Label>Display name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div><Label>Email</Label><Input value={u?.email ?? ""} disabled /></div>
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onCheckedChange={(v) => setActive(!!v)} /> Active (can sign in)</label>
              <p className="text-xs text-muted-foreground">MFA: {u?.mfa_enabled ? "enabled" : "not enabled"}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Roles</CardTitle><CardDescription>Global role assignments (chapter-scoped roles are managed separately)</CardDescription></CardHeader>
            <CardContent className="space-y-1.5">
              {(roles.data ?? []).map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-sm"><Checkbox checked={roleIds.has(r.id)} onCheckedChange={() => toggle(r.id)} /> {r.name}{r.is_system && <Badge variant="secondary" className="ml-1">system</Badge>}</label>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Teams</CardTitle></CardHeader>
            <CardContent>
              {u?.teams.length ? <div className="flex flex-wrap gap-1.5">{u.teams.map((t) => <Badge key={t.id} variant="muted">{t.name}</Badge>)}</div> : <p className="text-sm text-muted-foreground">Not on any team. Add from a team's page.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="h-4 w-4" /> Security</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div><Label>Set a new password</Label><div className="flex gap-2"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (6+ chars)" /><Button variant="outline" onClick={() => setPassword.mutate()} disabled={pw.length < 6 || setPassword.isPending}>Set</Button></div></div>
              {u?.is_active && <Button variant="outline" className="text-destructive" onClick={() => { if (confirm("Deactivate this user? They will no longer be able to sign in.")) deactivate.mutate(); }}><UserX className="h-4 w-4" /> Deactivate user</Button>}
            </CardContent>
          </Card>
        </div>
    </DetailShell>
  );
}
