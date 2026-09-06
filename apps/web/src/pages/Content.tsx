import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, FileText, Trash2, Lock, Globe } from "lucide-react";
import { api, type ContentItem, type ContentInput } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

type Draft = ContentInput & { id?: string };

const emptyDraft: Draft = { slug: "", section: "", title: "", summary: "", status: "draft", audience: [], body: {} };

export function Content() {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ["content"], queryFn: () => api.content.list() });
  const sections = useQuery({ queryKey: ["content-sections"], queryFn: api.content.sections });
  const audiences = useQuery({ queryKey: ["audiences"], queryFn: api.audiences });

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [bodyText, setBodyText] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const payload: ContentInput = {
        slug: d.slug, section: d.section, title: d.title, summary: d.summary,
        status: d.status, audience: d.audience, sort: d.sort,
        body: { markdown: bodyText },
      };
      return d.id ? api.content.update(d.id, payload) : api.content.create(payload);
    },
    onSuccess: () => { setOpen(false); qc.invalidateQueries({ queryKey: ["content"] }); toast.success("Saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to save"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.content.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["content"] }); toast.success("Deleted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to delete"),
  });

  function openNew() {
    setDraft({ ...emptyDraft, section: sections.data?.[0]?.key ?? "" });
    setBodyText("");
    setSlugTouched(false);
    setOpen(true);
  }
  function openEdit(it: ContentItem) {
    setDraft({ id: it.id, slug: it.slug, section: it.section, title: it.title, summary: it.summary ?? "", status: it.status, audience: it.audience ?? [], sort: it.sort });
    setBodyText(typeof it.body?.markdown === "string" ? (it.body.markdown as string) : "");
    setSlugTouched(true);
    setOpen(true);
  }

  const sectionLabel = (key: string) => sections.data?.find((s) => s.key === key)?.label ?? key;

  const cols = useMemo<ColumnDef<ContentItem, unknown>[]>(() => [
    { accessorKey: "title", header: "Title", cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.title}</div>
        <div className="text-xs text-muted-foreground">{row.original.summary}</div>
      </div>
    ) },
    { accessorKey: "section", header: "Section", cell: ({ row }) => <span className="capitalize">{sectionLabel(row.original.section)}</span> },
    { id: "audience", header: "Access", cell: ({ row }) => {
      const a = row.original.audience ?? [];
      if (a.length === 0) return <Badge variant="secondary" className="gap-1"><Globe className="h-3 w-3" /> All community</Badge>;
      return <div className="flex flex-wrap gap-1">{a.map((e) => <Badge key={e} variant="outline" className="gap-1"><Lock className="h-3 w-3" />{e}</Badge>)}</div>;
    } },
    { accessorKey: "status", header: "Status", cell: ({ row }) => (
      <Badge variant={row.original.status === "published" ? "success" : "muted"} dot className="capitalize">{row.original.status}</Badge>
    ) },
    { id: "actions", header: "", cell: ({ row }) => (
      <Button variant="ghost" size="icon" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${row.original.title}"?`)) remove.mutate(row.original.id); }}>
        <Trash2 className="h-4 w-4 text-muted-foreground" />
      </Button>
    ) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sections.data]);

  function toggleAudience(ent: string) {
    setDraft((d) => {
      const cur = d.audience ?? [];
      return { ...d, audience: cur.includes(ent) ? cur.filter((x) => x !== ent) : [...cur, ent] };
    });
  }

  return (
    <Layout>
      <PageHeader title="Content" description="Gated articles, perks, and resources for the community portal"
        actions={<Button onClick={openNew}><Plus className="h-4 w-4" /> New content</Button>} />

      <DataTable columns={cols} data={items.data ?? []} onRowClick={(r) => openEdit(r)} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{draft.id ? "Edit content" : "New content"}</DialogTitle></DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-2">
              <Label>Title</Label>
              <Input value={draft.title} onChange={(e) => {
                const title = e.target.value;
                setDraft((d) => ({ ...d, title, slug: slugTouched ? d.slug : slugify(title) }));
              }} placeholder="20% off at partner shops" />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Slug</Label>
                <Input value={draft.slug} onChange={(e) => { setSlugTouched(true); setDraft((d) => ({ ...d, slug: e.target.value })); }} placeholder="bike-shop-discount" />
              </div>
              <div className="grid gap-2">
                <Label>Section</Label>
                <Select value={draft.section} onValueChange={(v) => setDraft((d) => ({ ...d, section: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select section" /></SelectTrigger>
                  <SelectContent>
                    {sections.data?.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Summary</Label>
              <Input value={draft.summary} onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))} placeholder="One-line teaser shown in the list" />
            </div>

            <div className="grid gap-2">
              <Label>Body (Markdown)</Label>
              <Textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={8} placeholder="Show your digital membership card for **20% off**." />
            </div>

            <div className="grid gap-2">
              <Label>Who can see this?</Label>
              <p className="text-xs text-muted-foreground">Leave all unchecked for <strong>everyone in the community</strong>. Otherwise, members holding ANY selected access can view it.</p>
              <div className="grid grid-cols-2 gap-2 rounded-md border p-3 sm:grid-cols-3">
                {audiences.data?.filter((a) => a.entitlement !== "community").map((a) => (
                  <label key={a.entitlement} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={(draft.audience ?? []).includes(a.entitlement)} onCheckedChange={() => toggleAudience(a.entitlement)} />
                    <span className="truncate" title={`${a.label} (${a.entitlement})`}>{a.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <Label className="w-20">Status</Label>
              <Select value={draft.status} onValueChange={(v) => setDraft((d) => ({ ...d, status: v }))}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="published">Published</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!draft.title || !draft.slug || !draft.section || save.isPending} onClick={() => save.mutate(draft)}>
              <FileText className="h-4 w-4" /> {draft.id ? "Save changes" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
