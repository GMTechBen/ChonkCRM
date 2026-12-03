import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Repeat, MapPin, HandCoins, Type, TextCursorInput, Eye, Square } from "lucide-react";
import { api, money, type DonationPage } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { FormBuilder, type FormField } from "@/components/formbuilder/FormBuilder";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const PALETTE = [
  { type: "recurring", label: "Recurring toggle", icon: Repeat },
  { type: "chapter", label: "Chapter picker", icon: MapPin },
  { type: "cover_fees", label: "Cover fees", icon: HandCoins },
  { type: "heading", label: "Heading", icon: Type, defaults: { text: "Section heading" } },
  { type: "text_field", label: "Text question", icon: TextCursorInput, defaults: { label: "Your question" } },
];

export function DonationFormBuilder() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const page = useQuery({ queryKey: ["donation-page", id], queryFn: () => api.fundraising.getDonationPage(id) });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });

  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [presets, setPresets] = useState("25,50,100,250");
  const [fundId, setFundId] = useState("");
  const [fields, setFields] = useState<FormField[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const p = page.data;
    if (!p) return;
    setTitle(p.title);
    setIntro(p.intro ?? "");
    setFundId(p.default_fund_id ?? "");
    const cfg = p.config as { preset_amounts?: number[]; fields?: FormField[] };
    if (cfg.preset_amounts?.length) setPresets(cfg.preset_amounts.join(","));
    setFields(cfg.fields ?? []);
  }, [page.data]);

  const save = useMutation({
    mutationFn: () => {
      const preset_amounts = presets.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0);
      const body: Partial<DonationPage> = {
        title, intro, is_active: true,
        allow_recurring: fields.some((f) => f.type === "recurring"),
        allow_chapter_designation: fields.some((f) => f.type === "chapter"),
        default_fund_id: fundId || undefined,
        config: { preset_amounts, fields },
      };
      return api.fundraising.updateDonationPage(id, body);
    },
    onSuccess: () => { toast.success("Donation form saved"); qc.invalidateQueries({ queryKey: ["donation-page", id] }); qc.invalidateQueries({ queryKey: ["donation-pages"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const p = page.data;
  const presetList = presets.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0);

  const renderPreview = (f: FormField) => {
    switch (f.type) {
      case "recurring": return <p className="flex items-center gap-1.5 text-sm"><Square className="h-4 w-4" /> Make this a monthly gift</p>;
      case "chapter": return <div><p className="mb-1 text-xs text-muted-foreground">Chapter</p><div className="h-9 rounded-md border bg-muted/40" /></div>;
      case "cover_fees": return <p className="flex items-center gap-1.5 text-sm"><Square className="h-4 w-4" /> Add 3% to cover processing fees</p>;
      case "heading": return <p className="text-sm font-semibold">{String(f.props.text || "Heading")}</p>;
      case "text_field": return <div><p className="mb-1 text-xs text-muted-foreground">{String(f.props.label || "Question")}</p><div className="h-9 rounded-md border bg-muted/40" /></div>;
      default: return <span className="text-sm">{f.type}</span>;
    }
  };
  const renderInspector = (f: FormField, set: (props: Record<string, unknown>) => void) => {
    if (f.type === "heading") return <div className="space-y-1.5"><Label>Text</Label><Input value={String(f.props.text || "")} onChange={(e) => set({ ...f.props, text: e.target.value })} /></div>;
    if (f.type === "text_field") return <div className="space-y-1.5"><Label>Question label</Label><Input value={String(f.props.label || "")} onChange={(e) => set({ ...f.props, label: e.target.value })} /></div>;
    return <p className="text-sm text-muted-foreground">This field has no extra settings.</p>;
  };

  return (
    <DetailShell backTo="/fundraising" backLabel="Fundraising" loading={page.isLoading}
      title={title || "Donation form"} badge={p ? { label: `/${p.slug}`, variant: "muted" } : undefined}
      actions={
        <>
          <Dialog>
            <DialogTrigger asChild><Button variant="outline"><Eye className="h-4 w-4" /> Preview</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>{title || "Donation form"}</DialogTitle></DialogHeader>
              <div className="space-y-3 rounded-lg border p-4">
                {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
                <div className="flex flex-wrap gap-2">
                  {presetList.map((a) => <div key={a} className="rounded-md border px-4 py-2 text-sm font-medium">{money(a * 100)}</div>)}
                  <div className="rounded-md border px-4 py-2 text-sm text-muted-foreground">Other</div>
                </div>
                {fields.map((f) => <div key={f.id}>{renderPreview(f)}</div>)}
                <div className="h-9 rounded-md border bg-muted/40" />
                <div className="h-9 rounded-md border bg-muted/40" />
                <div className="rounded-md bg-primary py-2 text-center text-sm font-semibold text-primary-foreground">Donate</div>
              </div>
            </DialogContent>
          </Dialog>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save form"}</Button>
        </>
      }>
      <Card className="mb-4">
        <CardHeader className="pb-3"><CardTitle className="text-sm">Form settings</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Intro</Label><Input value={intro} onChange={(e) => setIntro(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Preset amounts ($)</Label><Input value={presets} onChange={(e) => setPresets(e.target.value)} placeholder="25,50,100" /></div>
          <div className="space-y-1.5">
            <Label>Default fund</Label>
            <Select value={fundId} onValueChange={setFundId}>
              <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
              <SelectContent>{(funds.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <FormBuilder fields={fields} onChange={setFields} palette={PALETTE}
        renderPreview={renderPreview} renderInspector={renderInspector}
        selectedId={selectedId} onSelect={setSelectedId} />

      {p && (
        <Card className="mt-4">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Embed snippet</CardTitle></CardHeader>
          <CardContent>
            <code className="block overflow-x-auto rounded bg-foreground/90 p-2 text-xs text-background">
              {`<div id="give"></div>\n<script src="${API_URL}/embed/chonk-embed.js"></script>\n<script>Chonk.mountDonation('#give',{apiUrl:'${API_URL}',pageSlug:'${p.slug}'})</script>`}
            </code>
          </CardContent>
        </Card>
      )}
    </DetailShell>
  );
}
