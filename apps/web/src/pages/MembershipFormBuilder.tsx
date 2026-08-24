import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Type, TextCursorInput, Eye } from "lucide-react";
import { api, money, type MembershipForm } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { FormBuilder, type FormField } from "@/components/formbuilder/FormBuilder";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const PALETTE = [
  { type: "heading", label: "Heading", icon: Type, defaults: { text: "Section heading" } },
  { type: "text_field", label: "Text question", icon: TextCursorInput, defaults: { label: "Your question" } },
];

export function MembershipFormBuilder() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const form = useQuery({ queryKey: ["membership-form", id], queryFn: () => api.membershipForms.get(id) });
  const types = useQuery({ queryKey: ["mtypes"], queryFn: api.memberships.types });

  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [fields, setFields] = useState<FormField[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const f = form.data;
    if (!f) return;
    setTitle(f.title); setIntro(f.intro); setTypeIds(f.type_ids ?? []);
    setFields(((f.config as { fields?: FormField[] }).fields) ?? []);
  }, [form.data]);

  const save = useMutation({
    mutationFn: () => api.membershipForms.update(id, {
      title, intro, is_active: true, type_ids: typeIds, config: { fields },
    } as Partial<MembershipForm>),
    onSuccess: () => { toast.success("Membership form saved"); qc.invalidateQueries({ queryKey: ["membership-form", id] }); qc.invalidateQueries({ queryKey: ["membership-forms"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const toggleType = (tid: string) =>
    setTypeIds((prev) => (prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]));

  const renderPreview = (f: FormField) =>
    f.type === "heading"
      ? <p className="text-sm font-semibold">{String(f.props.text || "Heading")}</p>
      : <div><p className="mb-1 text-xs text-muted-foreground">{String(f.props.label || "Question")}</p><div className="h-9 rounded-md border bg-muted/40" /></div>;
  const renderInspector = (f: FormField, set: (props: Record<string, unknown>) => void) =>
    f.type === "heading"
      ? <div className="space-y-1.5"><Label>Text</Label><Input value={String(f.props.text || "")} onChange={(e) => set({ ...f.props, text: e.target.value })} /></div>
      : <div className="space-y-1.5"><Label>Question label</Label><Input value={String(f.props.label || "")} onChange={(e) => set({ ...f.props, label: e.target.value })} /></div>;

  const chosenTypes = (types.data ?? []).filter((t) => typeIds.includes(t.id));
  const f = form.data;

  return (
    <DetailShell backTo="/memberships" backLabel="Memberships" loading={form.isLoading}
      title={title || "Membership form"} badge={f ? { label: `/${f.slug}`, variant: "muted" } : undefined}
      actions={
        <>
          <Dialog>
            <DialogTrigger asChild><Button variant="outline"><Eye className="h-4 w-4" /> Preview</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>{title || "Join"}</DialogTitle></DialogHeader>
              <div className="space-y-3 rounded-lg border p-4">
                {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
                <div className="space-y-2">
                  {chosenTypes.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                      <span className="font-medium">{t.name}</span><span>{money(t.price_cents)}/{t.duration_unit}</span>
                    </div>
                  ))}
                  {chosenTypes.length === 0 && <p className="text-sm text-muted-foreground">Select membership tiers to offer →</p>}
                </div>
                {fields.map((fl) => <div key={fl.id}>{renderPreview(fl)}</div>)}
                <div className="h-9 rounded-md border bg-muted/40" />
                <div className="rounded-md bg-primary py-2 text-center text-sm font-semibold text-primary-foreground">Join now</div>
              </div>
            </DialogContent>
          </Dialog>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save form"}</Button>
        </>
      }>
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Card className="h-fit">
          <CardHeader className="pb-3"><CardTitle className="text-sm">Form settings</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Intro</Label><Input value={intro} onChange={(e) => setIntro(e.target.value)} /></div>
            <div className="space-y-2">
              <Label>Tiers offered</Label>
              {(types.data ?? []).map((t) => (
                <label key={t.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={typeIds.includes(t.id)} onCheckedChange={() => toggleType(t.id)} />
                  {t.name} <span className="text-muted-foreground">· {money(t.price_cents)}</span>
                </label>
              ))}
            </div>
          </CardContent>
        </Card>

        <div>
          <FormBuilder fields={fields} onChange={setFields} palette={PALETTE}
            renderPreview={renderPreview} renderInspector={renderInspector}
            selectedId={selectedId} onSelect={setSelectedId} />
        </div>
      </div>
    </DetailShell>
  );
}
