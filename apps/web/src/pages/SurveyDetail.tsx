import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Copy, Send, Trash2, Type, AlignLeft, CircleDot, CheckSquare, ChevronDownSquare, Users } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { DetailShell } from "@/components/DetailShell";
import { FormBuilder, type FormField } from "@/components/formbuilder/FormBuilder";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";

const CHOICE = new Set(["radio", "checkbox", "dropdown"]);
const palette = [
  { type: "short_text", label: "Short text", icon: Type, defaults: { label: "Short answer" } },
  { type: "long_text", label: "Paragraph", icon: AlignLeft, defaults: { label: "Long answer" } },
  { type: "radio", label: "Single choice", icon: CircleDot, defaults: { label: "Pick one", options: ["Option 1", "Option 2"] } },
  { type: "checkbox", label: "Multiple choice", icon: CheckSquare, defaults: { label: "Select all that apply", options: ["Option 1", "Option 2"] } },
  { type: "dropdown", label: "Dropdown", icon: ChevronDownSquare, defaults: { label: "Choose…", options: ["Option 1", "Option 2"] } },
];

const asStr = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const asArr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

export function SurveyDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const survey = useQuery({ queryKey: ["survey", id], queryFn: () => api.surveys.get(id), enabled: !!id });

  const [tab, setTab] = useState("build");
  const [fields, setFields] = useState<FormField[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [thankYou, setThankYou] = useState("");

  useEffect(() => {
    if (survey.data) {
      setFields((survey.data.fields ?? []) as FormField[]);
      setTitle(survey.data.title);
      setDescription(survey.data.description);
      setThankYou(asStr(survey.data.settings?.thank_you));
    }
  }, [survey.data]);

  const save = useMutation({
    mutationFn: () => api.surveys.update(id, {
      title, description,
      fields: JSON.stringify(fields),
      settings: JSON.stringify({ ...(survey.data?.settings ?? {}), thank_you: thankYou }),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["survey", id] }); toast.success("Saved"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const setStatus = useMutation({
    mutationFn: (status: string) => api.surveys.setStatus(id, status),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["survey", id] }); qc.invalidateQueries({ queryKey: ["surveys"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const remove = useMutation({
    mutationFn: () => api.surveys.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["surveys"] }); navigate("/surveys"); },
  });

  const s = survey.data;
  if (!s) return <Layout><div className="p-6 text-muted-foreground">Loading…</div></Layout>;
  const publicUrl = `${location.origin}/s/${s.slug}`;
  const isPetition = s.kind === "petition";

  return (
    <Layout>
      <DetailShell
        backTo="/surveys" backLabel="Surveys"
        title={s.title}
        subtitle={<div className="flex items-center gap-2"><Badge variant={s.status === "published" ? "success" : s.status === "draft" ? "warning" : "muted"} className="capitalize">{s.status}</Badge><span className="capitalize text-muted-foreground">{s.kind}</span><span className="text-muted-foreground">· {s.response_count} responses</span></div>}
        actions={
          <div className="flex items-center gap-2">
            {s.status === "published" && (
              <Button variant="outline" size="sm" asChild><a href={publicUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> View</a></Button>
            )}
            {s.status === "published"
              ? <Button variant="outline" size="sm" onClick={() => setStatus.mutate("closed")}>Close</Button>
              : <Button size="sm" onClick={() => setStatus.mutate("published")}><Send className="h-4 w-4" /> Publish</Button>}
          </div>
        }
      >
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="build">Build</TabsTrigger>
            <TabsTrigger value="responses">Responses ({s.response_count})</TabsTrigger>
            <TabsTrigger value="results">Results</TabsTrigger>
          </TabsList>

          <TabsContent value="build" className="space-y-4">
            {s.status === "published" && (
              <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span className="truncate">Public link: <a href={publicUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{publicUrl}</a></span>
                <Button variant="ghost" size="sm" onClick={() => { navigator.clipboard.writeText(publicUrl); toast.success("Link copied"); }}><Copy className="h-4 w-4" /> Copy</Button>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div><Label>Thank-you message</Label><Input value={thankYou} onChange={(e) => setThankYou(e.target.value)} placeholder="Thanks for your response!" /></div>
            </div>
            <div><Label>Description</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} /></div>

            {isPetition ? (
              <Card>
                <CardHeader><CardTitle className="text-base">Petition</CardTitle><CardDescription>Signers provide their name, email, and an optional comment. Add questions below only if you want extra fields.</CardDescription></CardHeader>
              </Card>
            ) : null}

            <FormBuilder
              fields={fields} onChange={setFields} palette={palette} selectedId={selectedId} onSelect={setSelectedId}
              renderPreview={(f) => <FieldPreview f={f} />}
              renderInspector={(f, set) => <FieldInspector f={f} set={set} />}
            />

            <div className="flex items-center justify-between">
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { if (confirm("Delete this survey and all responses?")) remove.mutate(); }}><Trash2 className="h-4 w-4" /> Delete</Button>
              <Button onClick={() => save.mutate()} disabled={save.isPending}>Save changes</Button>
            </div>
          </TabsContent>

          <TabsContent value="responses"><ResponsesTab surveyId={id} /></TabsContent>
          <TabsContent value="results"><ResultsTab surveyId={id} isPetition={isPetition} /></TabsContent>
        </Tabs>
      </DetailShell>
    </Layout>
  );
}

function FieldPreview({ f }: { f: FormField }) {
  const label = asStr(f.props.label, "Untitled");
  const opts = asArr(f.props.options);
  return (
    <div className="text-left">
      <p className="text-sm font-medium">{label}</p>
      {f.type === "short_text" && <div className="mt-1 h-8 rounded border bg-muted/40" />}
      {f.type === "long_text" && <div className="mt-1 h-14 rounded border bg-muted/40" />}
      {CHOICE.has(f.type) && f.type !== "dropdown" && (
        <div className="mt-1 space-y-1">{opts.map((o, i) => <div key={i} className="flex items-center gap-2 text-sm text-muted-foreground"><span className={`h-3 w-3 border ${f.type === "radio" ? "rounded-full" : "rounded"}`} />{o}</div>)}</div>
      )}
      {f.type === "dropdown" && <div className="mt-1 flex h-8 items-center rounded border bg-muted/40 px-2 text-sm text-muted-foreground">{opts[0] ?? "Choose…"}</div>}
    </div>
  );
}

function FieldInspector({ f, set }: { f: FormField; set: (props: Record<string, unknown>) => void }) {
  const opts = asArr(f.props.options);
  return (
    <div className="space-y-3">
      <div><Label className="text-xs">Question label</Label><Input value={asStr(f.props.label)} onChange={(e) => set({ ...f.props, label: e.target.value })} /></div>
      {CHOICE.has(f.type) && (
        <div>
          <Label className="text-xs">Options (one per line)</Label>
          <Textarea rows={4} value={opts.join("\n")} onChange={(e) => set({ ...f.props, options: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} />
        </div>
      )}
    </div>
  );
}

function ResponsesTab({ surveyId }: { surveyId: string }) {
  const responses = useQuery({ queryKey: ["survey-responses", surveyId], queryFn: () => api.surveys.responses(surveyId) });
  const rows = responses.data ?? [];
  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Comment</TableHead><TableHead>Submitted</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.contact_id ? <Link to={`/contacts/${r.contact_id}`} className="text-primary hover:underline">{r.display_name || "—"}</Link> : (r.display_name || "Anonymous")}</TableCell>
                <TableCell className="text-muted-foreground">{r.email || "—"}</TableCell>
                <TableCell className="max-w-xs truncate text-muted-foreground">{r.comment || "—"}</TableCell>
                <TableCell className="text-muted-foreground">{new Date(r.submitted_at).toLocaleDateString()}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">No responses yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ResultsTab({ surveyId, isPetition }: { surveyId: string; isPetition: boolean }) {
  const stats = useQuery({ queryKey: ["survey-stats", surveyId], queryFn: () => api.surveys.stats(surveyId) });
  const d = stats.data;
  if (!d) return <p className="py-10 text-center text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex items-center gap-4 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary"><Users className="h-5 w-5" /></div>
          <div><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{isPetition ? "Signatures" : "Total responses"}</p><p className="text-2xl font-semibold">{d.response_count}</p></div>
        </CardContent>
      </Card>
      {d.questions.map((q) => {
        const max = Math.max(1, ...q.options.map((o) => o.count));
        return (
          <Card key={q.key}>
            <CardHeader><CardTitle className="text-base">{q.label}</CardTitle><CardDescription>{q.answers} answered</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {q.options.map((o) => (
                <div key={o.value}>
                  <div className="mb-1 flex items-center justify-between text-sm"><span>{o.value}</span><span className="font-medium text-muted-foreground">{o.count}</span></div>
                  <div className="h-2 w-full rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${(o.count / max) * 100}%` }} /></div>
                </div>
              ))}
              {q.options.length === 0 && <p className="text-sm text-muted-foreground">No answers yet.</p>}
            </CardContent>
          </Card>
        );
      })}
      {d.questions.length === 0 && !isPetition && <p className="py-8 text-center text-muted-foreground">Add single/multiple-choice questions to see result breakdowns here.</p>}
    </div>
  );
}
