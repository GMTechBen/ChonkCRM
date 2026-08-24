import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

const TOKENS = ["{{first_name}}", "{{last_name}}", "{{display_name}}", "{{email}}"];

export function TemplateDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["template", id], queryFn: () => api.comms.getTemplate(id) });

  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  useEffect(() => {
    if (q.data) {
      setName(q.data.name);
      setSubject(q.data.subject ?? "");
      setBody(q.data.body);
    }
  }, [q.data]);

  const save = useMutation({
    mutationFn: () => api.comms.updateTemplate(id, { name, subject, body }),
    onSuccess: () => { toast.success("Template saved"); qc.invalidateQueries({ queryKey: ["template", id] }); qc.invalidateQueries({ queryKey: ["templates"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const remove = useMutation({
    mutationFn: () => api.comms.deleteTemplate(id),
    onSuccess: () => { toast.success("Template deleted"); navigate("/comms"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Delete failed"),
  });

  const t = q.data;
  const preview = body
    .replaceAll("{{first_name}}", "Dana").replaceAll("{{last_name}}", "Rider")
    .replaceAll("{{display_name}}", "Dana Rider").replaceAll("{{email}}", "dana@example.org");

  const insertToken = (tok: string) => setBody((b) => b + tok);

  return (
    <DetailShell
      backTo="/comms"
      backLabel="Communications"
      loading={q.isLoading}
      title={t?.name ?? "Template"}
      badge={t ? { label: t.channel, variant: "secondary" } : undefined}
      actions={
        <>
          <Button variant="outline" onClick={() => remove.mutate()} disabled={remove.isPending}>
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Content</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            {t?.channel === "email" && (
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Body</Label>
              <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} className="font-mono text-sm" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Insert:</span>
              {TOKENS.map((tok) => (
                <Button key={tok} size="sm" variant="secondary" className="h-7 font-mono text-xs" onClick={() => insertToken(tok)}>
                  {tok}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Preview</CardTitle>
            <CardDescription>Rendered with sample contact data</CardDescription>
          </CardHeader>
          <CardContent>
            {t?.channel === "email" && subject && (
              <p className="mb-2 border-b pb-2 text-sm font-semibold">
                {subject.replaceAll("{{first_name}}", "Dana").replaceAll("{{display_name}}", "Dana Rider")}
              </p>
            )}
            <div className="whitespace-pre-wrap rounded-md bg-muted/40 p-4 text-sm">{preview || "…"}</div>
          </CardContent>
        </Card>
      </div>
    </DetailShell>
  );
}
