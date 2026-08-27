import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Save, Trash2, X, UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

export function TeamDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ["admin-team", id], queryFn: () => api.admin.getTeam(id) });
  const users = useQuery({ queryKey: ["admin-users"], queryFn: api.admin.users });
  const chapters = useQuery({ queryKey: ["chapters"], queryFn: api.chapters });

  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [addUser, setAddUser] = useState("");
  useEffect(() => { if (team.data) { setName(team.data.name); setDesc(team.data.description); setChapterId(team.data.chapter_id ?? ""); } }, [team.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-team", id] });
  const save = useMutation({
    mutationFn: () => api.admin.updateTeam(id, { name, description: desc, chapter_id: chapterId }),
    onSuccess: () => { toast.success("Saved"); refresh(); qc.invalidateQueries({ queryKey: ["admin-teams"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const addMember = useMutation({ mutationFn: (uid: string) => api.admin.addTeamMember(id, uid), onSuccess: () => { setAddUser(""); refresh(); } });
  const removeMember = useMutation({ mutationFn: (uid: string) => api.admin.removeTeamMember(id, uid), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.admin.deleteTeam(id), onSuccess: () => { toast.success("Team deleted"); navigate("/settings?tab=teams"); } });

  const t = team.data;
  const memberIds = new Set((t?.members ?? []).map((m) => m.id));
  const candidates = (users.data ?? []).filter((u) => !memberIds.has(u.id));

  return (
    <DetailShell backTo="/settings?tab=teams" backLabel="Teams" title={t?.name || "Team"}
      actions={<Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>}
      loading={team.isLoading}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><Label>Description</Label><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
            <div><Label>Chapter</Label>
              <Select value={chapterId || "none"} onValueChange={(v) => setChapterId(v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="No chapter" /></SelectTrigger>
                <SelectContent><SelectItem value="none">No chapter</SelectItem>{(chapters.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {t?.roles.length ? <div className="text-sm"><span className="text-muted-foreground">Grants roles:</span> {t.roles.map((r) => r.name).join(", ")}</div> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Members ({t?.members.length ?? 0})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              {(t?.members ?? []).map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-sm">
                  <span className="min-w-0 truncate">{m.name || m.email}</span>
                  <button onClick={() => removeMember.mutate(m.id)} className="text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>
                </div>
              ))}
              {t?.members.length === 0 && <p className="text-sm text-muted-foreground">No members yet.</p>}
            </div>
            <div className="flex gap-2">
              <Select value={addUser} onValueChange={setAddUser}>
                <SelectTrigger><SelectValue placeholder="Add a member…" /></SelectTrigger>
                <SelectContent>{candidates.map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name || u.email}</SelectItem>)}</SelectContent>
              </Select>
              <Button variant="outline" disabled={!addUser || addMember.isPending} onClick={() => addMember.mutate(addUser)}><UserPlus className="h-4 w-4" /> Add</Button>
            </div>
          </CardContent>
        </Card>
      </div>
      <Button variant="outline" className="mt-4 text-destructive" onClick={() => { if (confirm("Delete this team?")) del.mutate(); }}><Trash2 className="h-4 w-4" /> Delete team</Button>
    </DetailShell>
  );
}
