import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2, Copy, Save } from "lucide-react";
import {
  api, type AdminUser, type AdminRole, type AdminTeam, type AdminConnector,
  type CustomField, type ApiKey, type Webhook, type AutomationRule,
  type OrgSettings,
} from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";

const TABS = ["users", "roles", "teams", "apikeys", "webhooks", "automation", "connectors", "fields", "organization"];

export function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get("tab") ?? "") ? params.get("tab")! : "users";
  return (
    <Layout>
      <PageHeader title="Settings" description="Platform administration & configuration" />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="apikeys">API Keys</TabsTrigger>
          <TabsTrigger value="webhooks">Webhooks</TabsTrigger>
          <TabsTrigger value="automation">Automation</TabsTrigger>
          <TabsTrigger value="connectors">Connectors</TabsTrigger>
          <TabsTrigger value="fields">Custom Fields</TabsTrigger>
          <TabsTrigger value="organization">Organization</TabsTrigger>
        </TabsList>
        <TabsContent value="users"><UsersTab /></TabsContent>
        <TabsContent value="roles"><RolesTab /></TabsContent>
        <TabsContent value="teams"><TeamsTab /></TabsContent>
        <TabsContent value="apikeys"><ApiKeysTab /></TabsContent>
        <TabsContent value="webhooks"><WebhooksTab /></TabsContent>
        <TabsContent value="automation"><AutomationTab /></TabsContent>
        <TabsContent value="connectors"><ConnectorsTab /></TabsContent>
        <TabsContent value="fields"><CustomFieldsTab /></TabsContent>
        <TabsContent value="organization"><OrganizationTab /></TabsContent>
      </Tabs>
    </Layout>
  );
}

function UsersTab() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["admin-users"], queryFn: api.admin.users });
  const cols = useMemo<ColumnDef<AdminUser, unknown>[]>(() => [
    { accessorKey: "display_name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.display_name || "—"}</span> },
    { accessorKey: "email", header: "Email" },
    { id: "roles", header: "Roles", cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.roles.length ? row.original.roles.map((r) => <Badge key={r} variant="muted">{r}</Badge>) : <span className="text-muted-foreground">none</span>}</div> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "disabled"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search users…" tableKey="settings-users"
    onRowClick={(u) => nav(`/settings/users/${u.id}`)} toolbar={<NewUserDialog />} />;
}

function NewUserDialog() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const roles = useQuery({ queryKey: ["admin-roles"], queryFn: api.admin.roles });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", display_name: "", password: "" });
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const create = useMutation({
    mutationFn: () => api.admin.createUser({ ...form, role_ids: [...roleIds] }),
    onSuccess: (u) => { setOpen(false); setForm({ email: "", display_name: "", password: "" }); setRoleIds(new Set()); qc.invalidateQueries({ queryKey: ["admin-users"] }); toast.success("User created"); nav(`/settings/users/${u.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const toggle = (rid: string) => setRoleIds((s) => { const n = new Set(s); n.has(rid) ? n.delete(rid) : n.add(rid); return n; });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> Add user</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Add staff user</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="staff@chonkcrm.com" /></div>
          <div className="space-y-1.5"><Label>Display name</Label><Input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="Jane Trailbuilder" /></div>
          <div className="space-y-1.5"><Label>Temporary password</Label><Input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="6+ characters" /><p className="text-xs text-muted-foreground">Share securely; they can change it after signing in.</p></div>
          <div className="space-y-1.5"><Label>Roles</Label>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
              {(roles.data ?? []).map((r) => <label key={r.id} className="flex items-center gap-2 text-sm"><Checkbox checked={roleIds.has(r.id)} onCheckedChange={() => toggle(r.id)} /> {r.name}</label>)}
            </div>
          </div>
        </div>
        <DialogFooter><Button disabled={!form.email || form.password.length < 6 || create.isPending} onClick={() => create.mutate()}>Create user</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RolesTab() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-roles"], queryFn: api.admin.roles });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const create = useMutation({
    mutationFn: () => api.admin.createRole(form),
    onSuccess: (r) => { setOpen(false); setForm({ name: "", description: "" }); qc.invalidateQueries({ queryKey: ["admin-roles"] }); toast.success("Role created"); nav(`/settings/roles/${r.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const cols = useMemo<ColumnDef<AdminRole, unknown>[]>(() => [
    { accessorKey: "name", header: "Role", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "description", header: "Description", cell: ({ row }) => <span className="text-muted-foreground">{row.original.description || "—"}</span> },
    { id: "perms", header: "Permissions", cell: ({ row }) => <Badge variant="muted">{row.original.permissions.includes("*") ? "all (superuser)" : `${row.original.permissions.length} grants`}</Badge> },
    { accessorKey: "is_system", header: "", cell: ({ row }) => row.original.is_system ? <Badge variant="secondary">system</Badge> : null },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search roles…" tableKey="settings-roles"
    onRowClick={(r) => nav(`/settings/roles/${r.id}`)}
    toolbar={
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New role</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>New role</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Chapter Coordinator" /></div>
            <div className="space-y-1.5"><Label>Description</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <p className="text-xs text-muted-foreground">Create the role, then assign permissions on its page.</p>
          </div>
          <DialogFooter><Button disabled={!form.name || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    } />;
}

function TeamsTab() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-teams"], queryFn: api.admin.teams });
  const chapters = useQuery({ queryKey: ["chapters"], queryFn: api.chapters });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", chapter_id: "" });
  const create = useMutation({
    mutationFn: () => api.admin.createTeam({ name: form.name, chapter_id: form.chapter_id || undefined }),
    onSuccess: (t) => { setOpen(false); setForm({ name: "", chapter_id: "" }); qc.invalidateQueries({ queryKey: ["admin-teams"] }); toast.success("Team created"); nav(`/settings/teams/${t.id}`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const cols = useMemo<ColumnDef<AdminTeam, unknown>[]>(() => [
    { accessorKey: "name", header: "Team", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "description", header: "Description", cell: ({ row }) => <span className="text-muted-foreground">{row.original.description || "—"}</span> },
    { id: "members", header: "Members", cell: ({ row }) => <Badge variant="muted">{row.original.members}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search teams…" emptyMessage="No teams yet." tableKey="settings-teams"
    onRowClick={(t) => nav(`/settings/teams/${t.id}`)}
    toolbar={
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New team</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>New team</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Trail Crew" /></div>
            <div className="space-y-1.5"><Label>Chapter (optional)</Label>
              <Select value={form.chapter_id || "none"} onValueChange={(v) => setForm({ ...form, chapter_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue placeholder="No chapter" /></SelectTrigger>
                <SelectContent><SelectItem value="none">No chapter</SelectItem>{(chapters.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button disabled={!form.name || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    } />;
}

function ApiKeysTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-apikeys"], queryFn: api.admin.apiKeys });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [edit, setEdit] = useState<ApiKey | null>(null);
  const create = useMutation({
    mutationFn: () => api.admin.createApiKey({ name }),
    onSuccess: (k) => { setName(""); setCreated(k.key ?? null); qc.invalidateQueries({ queryKey: ["admin-apikeys"] }); if (!k.key) setOpen(false); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.admin.revokeApiKey(id),
    onSuccess: () => { toast.success("Key revoked"); qc.invalidateQueries({ queryKey: ["admin-apikeys"] }); },
  });
  const cols = useMemo<ColumnDef<ApiKey, unknown>[]>(() => [
    { accessorKey: "name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "prefix", header: "Prefix", cell: ({ row }) => <code className="text-xs">{row.original.prefix}…</code> },
    { id: "status", header: "Status", cell: ({ row }) => <Badge variant={row.original.revoked_at ? "muted" : "success"}>{row.original.revoked_at ? "revoked" : "active"}</Badge> },
    { id: "actions", header: "", cell: ({ row }) => !row.original.revoked_at && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); revoke.mutate(row.original.id); }}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <>
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search keys…" tableKey="settings-apikeys"
      onRowClick={(k) => setEdit(k)}
      toolbar={
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setCreated(null); }}>
          <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New key</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New API key</DialogTitle></DialogHeader>
            {created ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Copy this key now — it won't be shown again.</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded bg-muted p-2 text-xs">{created}</code>
                  <Button size="icon" variant="outline" onClick={() => { navigator.clipboard.writeText(created); toast.success("Copied"); }}><Copy className="h-4 w-4" /></Button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Zapier integration" /></div>
                <DialogFooter><Button disabled={!name || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      } />
    <ApiKeySheet keyRow={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function ApiKeySheet({ keyRow, onClose }: { keyRow: ApiKey | null; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["admin-key", keyRow?.id], queryFn: () => api.admin.getKey(keyRow!.id), enabled: !!keyRow });
  const [name, setName] = useState("");
  const [perms, setPerms] = useState("");
  useEffect(() => { if (detail.data) { setName(detail.data.name); setPerms((detail.data.permissions ?? []).join(", ")); } }, [detail.data]);
  const save = useMutation({
    mutationFn: () => api.admin.updateKey(keyRow!.id, { name, permissions: perms.split(",").map((s) => s.trim()).filter(Boolean) }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["admin-apikeys"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Sheet open={!!keyRow} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <SheetHeader><SheetTitle>Edit API key</SheetTitle></SheetHeader>
        <div className="space-y-3 px-4">
          <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Permissions (comma-separated, blank = full access)</Label><Input value={perms} onChange={(e) => setPerms(e.target.value)} placeholder="contacts.read, donations.read" /></div>
          <p className="text-xs text-muted-foreground">Prefix <code>{keyRow?.prefix}…</code>{keyRow?.last_used_at ? ` · last used ${new Date(keyRow.last_used_at).toLocaleDateString()}` : " · never used"}</p>
        </div>
        <div className="mt-4 flex justify-end px-4"><Button onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button></div>
      </SheetContent>
    </Sheet>
  );
}

function WebhooksTab() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-webhooks"], queryFn: api.admin.webhooks });
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState("contact.created,donation.completed");
  const create = useMutation({
    mutationFn: () => api.admin.createWebhook({ url, events: events.split(",").map((s) => s.trim()).filter(Boolean) }),
    onSuccess: () => { setUrl(""); setOpen(false); qc.invalidateQueries({ queryKey: ["admin-webhooks"] }); toast.success("Webhook created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const del = useMutation({ mutationFn: (id: string) => api.admin.deleteWebhook(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-webhooks"] }) });
  const cols = useMemo<ColumnDef<Webhook, unknown>[]>(() => [
    { accessorKey: "url", header: "URL", cell: ({ row }) => <code className="text-xs">{row.original.url}</code> },
    { id: "events", header: "Events", cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.events.map((e) => <Badge key={e} variant="muted">{e}</Badge>)}</div> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "off"}</Badge> },
    { id: "actions", header: "", cell: ({ row }) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); del.mutate(row.original.id); }}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search webhooks…" tableKey="settings-webhooks"
      onRowClick={(w) => nav(`/settings/webhooks/${w.id}`)}
      toolbar={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New webhook</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New webhook</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5"><Label>Endpoint URL</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
              <div className="space-y-1.5"><Label>Events (comma-separated)</Label><Input value={events} onChange={(e) => setEvents(e.target.value)} /></div>
            </div>
            <DialogFooter><Button disabled={!url || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      } />
  );
}

function AutomationTab() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["admin-rules"], queryFn: api.admin.rules });
  const cols = useMemo<ColumnDef<AutomationRule, unknown>[]>(() => [
    { accessorKey: "name", header: "Rule", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "trigger", header: "Trigger", cell: ({ row }) => <Badge variant="muted">{row.original.trigger}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "off"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search rules…" emptyMessage="No automation rules yet." tableKey="settings-rules"
    onRowClick={() => nav("/automations")}
    toolbar={<Button className="ml-auto" onClick={() => nav("/automations")}><Plus className="h-4 w-4" /> Open builder</Button>} />;
}

function ConnectorsTab() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["admin-connectors"], queryFn: api.admin.connectors });
  const cols = useMemo<ColumnDef<AdminConnector, unknown>[]>(() => [
    { accessorKey: "name", header: "Connector", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "kind", header: "Kind", cell: ({ row }) => <Badge variant="muted">{row.original.kind}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "off"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search connectors…" emptyMessage="No connectors configured." tableKey="settings-connectors"
    onRowClick={(c) => nav(`/settings/connectors/${c.id}`)} />;
}

function CustomFieldsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-fields"], queryFn: () => api.admin.customFields() });
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<CustomField | null>(null);
  const [form, setForm] = useState({ entity_type: "contact", key: "", label: "", data_type: "text" });
  const create = useMutation({
    mutationFn: () => api.admin.createCustomField(form),
    onSuccess: () => { setForm({ entity_type: "contact", key: "", label: "", data_type: "text" }); setOpen(false); qc.invalidateQueries({ queryKey: ["admin-fields"] }); toast.success("Field created"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const del = useMutation({ mutationFn: (id: string) => api.admin.deleteCustomField(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-fields"] }) });
  const cols = useMemo<ColumnDef<CustomField, unknown>[]>(() => [
    { accessorKey: "entity_type", header: "Entity", cell: ({ row }) => <Badge variant="muted" className="capitalize">{row.original.entity_type}</Badge> },
    { accessorKey: "label", header: "Label", cell: ({ row }) => <span className="font-medium">{row.original.label}</span> },
    { accessorKey: "key", header: "Key", cell: ({ row }) => <code className="text-xs">{row.original.key}</code> },
    { accessorKey: "data_type", header: "Type", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.data_type}</span> },
    { id: "actions", header: "", cell: ({ row }) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); del.mutate(row.original.id); }}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <>
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search fields…" emptyMessage="No custom fields yet." tableKey="settings-fields"
      onRowClick={(f) => setEdit(f)}
      toolbar={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button className="ml-auto"><Plus className="h-4 w-4" /> New field</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New custom field</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>Entity</Label>
                  <Select value={form.entity_type} onValueChange={(v) => setForm({ ...form, entity_type: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{["contact", "organization", "order", "event", "membership"].map((e) => <SelectItem key={e} value={e} className="capitalize">{e}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label>Type</Label>
                  <Select value={form.data_type} onValueChange={(v) => setForm({ ...form, data_type: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{["text", "number", "date", "boolean", "select"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5"><Label>Label</Label><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="T-shirt size" /></div>
              <div className="space-y-1.5"><Label>Key</Label><Input value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="tshirt_size" /></div>
            </div>
            <DialogFooter><Button disabled={!form.key || !form.label || create.isPending} onClick={() => create.mutate()}>Create</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      } />
    <CustomFieldSheet field={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function CustomFieldSheet({ field, onClose }: { field: CustomField | null; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["admin-field", field?.id], queryFn: () => api.admin.getField(field!.id), enabled: !!field });
  const [label, setLabel] = useState("");
  const [dataType, setDataType] = useState("text");
  const [required, setRequired] = useState(false);
  const [active, setActive] = useState(true);
  const [options, setOptions] = useState("");
  useEffect(() => {
    if (detail.data) { setLabel(detail.data.label); setDataType(detail.data.data_type); setRequired(detail.data.is_required); setActive(detail.data.is_active); setOptions((detail.data.options ?? []).join(", ")); }
  }, [detail.data]);
  const save = useMutation({
    mutationFn: () => api.admin.updateField(field!.id, { label, data_type: dataType, is_required: required, is_active: active, options: options.split(",").map((s) => s.trim()).filter(Boolean) }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["admin-fields"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Sheet open={!!field} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <SheetHeader><SheetTitle>Edit custom field</SheetTitle></SheetHeader>
        <div className="space-y-3 px-4">
          <p className="text-xs text-muted-foreground"><Badge variant="muted" className="capitalize">{field?.entity_type}</Badge> · <code>{field?.key}</code></p>
          <div className="space-y-1.5"><Label>Label</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Type</Label>
            <Select value={dataType} onValueChange={setDataType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["text", "number", "date", "boolean", "select"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {dataType === "select" && <div className="space-y-1.5"><Label>Options (comma-separated)</Label><Input value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Small, Medium, Large" /></div>}
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={required} onCheckedChange={(v) => setRequired(!!v)} /> Required</label>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onCheckedChange={(v) => setActive(!!v)} /> Active</label>
        </div>
        <div className="mt-4 flex justify-end px-4"><Button onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button></div>
      </SheetContent>
    </Sheet>
  );
}

function OrganizationTab() {
  const qc = useQueryClient();
  const org = useQuery({ queryKey: ["org-settings"], queryFn: api.admin.orgSettings });
  const audit = useQuery({ queryKey: ["audit-log"], queryFn: () => api.admin.auditLog(50) });
  const [f, setF] = useState<OrgSettings | null>(null);
  useEffect(() => { if (org.data) setF(org.data); }, [org.data]);
  const addr = (f?.address ?? {}) as Record<string, string>;
  const setAddr = (k: string, v: string) => setF((p) => p && ({ ...p, address: { ...p.address, [k]: v } }));
  const save = useMutation({
    mutationFn: () => api.admin.saveOrgSettings(f!),
    onSuccess: () => { toast.success("Settings saved"); qc.invalidateQueries({ queryKey: ["org-settings"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  if (!f) return <div className="py-12 text-center text-muted-foreground">Loading…</div>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-base">Organization profile</CardTitle><CardDescription>Shown on receipts, emails, and the public portal.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5"><Label>Organization name</Label><Input value={f.org_name} onChange={(e) => setF({ ...f, org_name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Brand color</Label><div className="flex gap-2"><Input type="color" className="h-9 w-14 p-1" value={f.brand_color} onChange={(e) => setF({ ...f, brand_color: e.target.value })} /><Input value={f.brand_color} onChange={(e) => setF({ ...f, brand_color: e.target.value })} /></div></div>
            <div className="space-y-1.5"><Label>Default currency</Label>
              <Select value={f.currency} onValueChange={(v) => setF({ ...f, currency: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["USD", "CAD", "EUR", "GBP", "AUD"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5"><Label>Timezone</Label>
            <Select value={f.timezone} onValueChange={(v) => setF({ ...f, timezone: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "UTC"].map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Street</Label><Input value={addr.street ?? ""} onChange={(e) => setAddr("street", e.target.value)} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5"><Label>City</Label><Input value={addr.city ?? ""} onChange={(e) => setAddr("city", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>State</Label><Input value={addr.state ?? ""} onChange={(e) => setAddr("state", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>ZIP</Label><Input value={addr.zip ?? ""} onChange={(e) => setAddr("zip", e.target.value)} /></div>
          </div>
          <Button onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save</Button>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Security</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <label className="flex items-start gap-2 text-sm"><Checkbox checked={f.require_mfa} onCheckedChange={(v) => setF({ ...f, require_mfa: !!v })} /> <span>Require multi-factor authentication for all staff<br /><span className="text-xs text-muted-foreground">Users without MFA must enroll on next sign-in.</span></span></label>
            <p className="text-xs text-muted-foreground">Staff sessions use signed HS256 JWTs. Sign-ins are recorded in the audit log below.</p>
            <Button variant="outline" size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="h-4 w-4" /> Save security</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Audit log</CardTitle><CardDescription>Recent administrative actions</CardDescription></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Entity</TableHead><TableHead>Actor</TableHead><TableHead className="text-right">When</TableHead></TableRow></TableHeader>
              <TableBody>
                {(audit.data ?? []).map((a, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs">{a.action}</TableCell>
                    <TableCell className="text-muted-foreground">{a.entity_type}</TableCell>
                    <TableCell className="text-muted-foreground">{a.actor || "system"}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">{new Date(a.at).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
                {(audit.data?.length ?? 0) === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No audit entries yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
