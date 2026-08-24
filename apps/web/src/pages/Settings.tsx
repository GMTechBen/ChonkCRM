import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2, Copy } from "lucide-react";
import {
  api, type AdminUser, type AdminRole, type AdminTeam, type AdminConnector,
  type CustomField, type ApiKey, type Webhook, type AutomationRule,
} from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

export function Settings() {
  return (
    <Layout>
      <PageHeader title="Settings" description="Platform administration & configuration" />
      <Tabs defaultValue="users">
        <TabsList className="flex-wrap">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="apikeys">API Keys</TabsTrigger>
          <TabsTrigger value="webhooks">Webhooks</TabsTrigger>
          <TabsTrigger value="automation">Automation</TabsTrigger>
          <TabsTrigger value="connectors">Connectors</TabsTrigger>
          <TabsTrigger value="fields">Custom Fields</TabsTrigger>
        </TabsList>
        <TabsContent value="users"><UsersTab /></TabsContent>
        <TabsContent value="roles"><RolesTab /></TabsContent>
        <TabsContent value="teams"><TeamsTab /></TabsContent>
        <TabsContent value="apikeys"><ApiKeysTab /></TabsContent>
        <TabsContent value="webhooks"><WebhooksTab /></TabsContent>
        <TabsContent value="automation"><AutomationTab /></TabsContent>
        <TabsContent value="connectors"><ConnectorsTab /></TabsContent>
        <TabsContent value="fields"><CustomFieldsTab /></TabsContent>
      </Tabs>
    </Layout>
  );
}

function UsersTab() {
  const q = useQuery({ queryKey: ["admin-users"], queryFn: api.admin.users });
  const cols = useMemo<ColumnDef<AdminUser, unknown>[]>(() => [
    { accessorKey: "display_name", header: "Name", cell: ({ row }) => <span className="font-medium">{row.original.display_name || "—"}</span> },
    { accessorKey: "email", header: "Email" },
    { id: "roles", header: "Roles", cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.roles.length ? row.original.roles.map((r) => <Badge key={r} variant="muted">{r}</Badge>) : <span className="text-muted-foreground">none</span>}</div> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "disabled"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search users…" />;
}

function RolesTab() {
  const q = useQuery({ queryKey: ["admin-roles"], queryFn: api.admin.roles });
  const cols = useMemo<ColumnDef<AdminRole, unknown>[]>(() => [
    { accessorKey: "name", header: "Role", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "description", header: "Description", cell: ({ row }) => <span className="text-muted-foreground">{row.original.description || "—"}</span> },
    { id: "perms", header: "Permissions", cell: ({ row }) => <Badge variant="muted">{row.original.permissions.includes("*") ? "all (superuser)" : `${row.original.permissions.length} grants`}</Badge> },
    { accessorKey: "is_system", header: "", cell: ({ row }) => row.original.is_system ? <Badge variant="secondary">system</Badge> : null },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search roles…" />;
}

function TeamsTab() {
  const q = useQuery({ queryKey: ["admin-teams"], queryFn: api.admin.teams });
  const cols = useMemo<ColumnDef<AdminTeam, unknown>[]>(() => [
    { accessorKey: "name", header: "Team", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "description", header: "Description", cell: ({ row }) => <span className="text-muted-foreground">{row.original.description || "—"}</span> },
    { id: "members", header: "Members", cell: ({ row }) => <Badge variant="muted">{row.original.members}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search teams…" emptyMessage="No teams yet." />;
}

function ApiKeysTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-apikeys"], queryFn: api.admin.apiKeys });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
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
    { id: "actions", header: "", cell: ({ row }) => !row.original.revoked_at && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(row.original.id)}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search keys…"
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
  );
}

function WebhooksTab() {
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
    { id: "actions", header: "", cell: ({ row }) => <Button size="sm" variant="ghost" onClick={() => del.mutate(row.original.id)}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search webhooks…"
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
  const q = useQuery({ queryKey: ["admin-rules"], queryFn: api.admin.rules });
  const cols = useMemo<ColumnDef<AutomationRule, unknown>[]>(() => [
    { accessorKey: "name", header: "Rule", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "trigger", header: "Trigger", cell: ({ row }) => <Badge variant="muted">{row.original.trigger}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "off"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search rules…" emptyMessage="No automation rules yet." />;
}

function ConnectorsTab() {
  const q = useQuery({ queryKey: ["admin-connectors"], queryFn: api.admin.connectors });
  const cols = useMemo<ColumnDef<AdminConnector, unknown>[]>(() => [
    { accessorKey: "name", header: "Connector", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "kind", header: "Kind", cell: ({ row }) => <Badge variant="muted">{row.original.kind}</Badge> },
    { accessorKey: "is_active", header: "Status", cell: ({ row }) => <Badge variant={row.original.is_active ? "success" : "muted"}>{row.original.is_active ? "active" : "off"}</Badge> },
  ], []);
  return <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search connectors…" emptyMessage="No connectors configured." />;
}

function CustomFieldsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-fields"], queryFn: () => api.admin.customFields() });
  const [open, setOpen] = useState(false);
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
    { id: "actions", header: "", cell: ({ row }) => <Button size="sm" variant="ghost" onClick={() => del.mutate(row.original.id)}><Trash2 className="h-4 w-4" /></Button> },
  ], []);
  return (
    <DataTable columns={cols} data={q.data ?? []} loading={q.isLoading} searchPlaceholder="Search fields…" emptyMessage="No custom fields yet."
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
  );
}
