import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Plus, X, Users } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

type FieldKey = "q" | "chapter_id" | "tag_id" | "lifecycle_stage" | "has_skill" | "has_cert" | "do_not_email";
interface Condition { id: number; field: FieldKey; value: string }

const FIELD_LABELS: Record<FieldKey, string> = {
  q: "Name/email contains", chapter_id: "Chapter", tag_id: "Has tag",
  lifecycle_stage: "Lifecycle stage", has_skill: "Has skill", has_cert: "Has certification",
  do_not_email: "Do-not-email",
};
const LIFECYCLES = ["donor", "member", "volunteer", "prospect", "lapsed"];
let cseq = 0;

export function SegmentBuilder() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [conditions, setConditions] = useState<Condition[]>([]);

  const chapters = useQuery({ queryKey: ["chapters"], queryFn: api.chapters });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const skills = useQuery({ queryKey: ["skills"], queryFn: api.volunteer.skills });
  const certs = useQuery({ queryKey: ["certs"], queryFn: api.volunteer.certs });

  const filter = useMemo(() => {
    const f: Record<string, unknown> = {};
    for (const c of conditions) {
      if (c.field === "do_not_email") f[c.field] = c.value === "true";
      else if (c.value) f[c.field] = c.value;
    }
    return f;
  }, [conditions]);

  const preview = useQuery({
    queryKey: ["segment-preview", filter],
    queryFn: () => api.lists.previewSegment(filter),
  });

  const save = useMutation({
    mutationFn: () => api.lists.create({ name, kind: "smart", filter }),
    onSuccess: () => { toast.success("Segment saved"); navigate("/lists"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const addCondition = () => setConditions((c) => [...c, { id: ++cseq, field: "chapter_id", value: "" }]);
  const update = (id: number, patch: Partial<Condition>) =>
    setConditions((c) => c.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id: number) => setConditions((c) => c.filter((x) => x.id !== id));

  const valueControl = (c: Condition) => {
    const opts = (items: { id: string; name?: string; label?: string }[]) => (
      <Select value={c.value} onValueChange={(v) => update(c.id, { value: v })}>
        <SelectTrigger className="w-56"><SelectValue placeholder="Choose…" /></SelectTrigger>
        <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label ?? i.name}</SelectItem>)}</SelectContent>
      </Select>
    );
    switch (c.field) {
      case "q": return <Input className="w-56" value={c.value} onChange={(e) => update(c.id, { value: e.target.value })} placeholder="text…" />;
      case "chapter_id": return opts(chapters.data ?? []);
      case "tag_id": return opts(tags.data ?? []);
      case "has_skill": return opts(skills.data ?? []);
      case "has_cert": return opts(certs.data ?? []);
      case "lifecycle_stage":
        return (
          <Select value={c.value} onValueChange={(v) => update(c.id, { value: v })}>
            <SelectTrigger className="w-56"><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent>{LIFECYCLES.map((l) => <SelectItem key={l} value={l} className="capitalize">{l}</SelectItem>)}</SelectContent>
          </Select>
        );
      case "do_not_email":
        return (
          <Select value={c.value} onValueChange={(v) => update(c.id, { value: v })}>
            <SelectTrigger className="w-56"><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent><SelectItem value="true">Yes</SelectItem><SelectItem value="false">No</SelectItem></SelectContent>
          </Select>
        );
    }
  };

  return (
    <Layout>
      <PageHeader title="Segment builder" description="Build a smart segment; it re-evaluates live as contacts change." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Conditions (all must match)</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {conditions.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2">
                <Select value={c.field} onValueChange={(v) => update(c.id, { field: v as FieldKey, value: "" })}>
                  <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => <SelectItem key={k} value={k}>{FIELD_LABELS[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
                {valueControl(c)}
                <Button variant="ghost" size="icon" onClick={() => remove(c.id)}><X className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button variant="outline" onClick={addCondition}><Plus className="h-4 w-4" /> Add condition</Button>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader><CardTitle>Matching contacts</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-primary"><Users className="h-6 w-6" /></div>
              <div>
                <p className="text-3xl font-semibold">{preview.isFetching ? "…" : preview.data?.count ?? 0}</p>
                <p className="text-xs text-muted-foreground">contacts match</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Segment name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Certified sawyers in Methow" />
            </div>
            <Button className="w-full" disabled={!name || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save as smart segment"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
