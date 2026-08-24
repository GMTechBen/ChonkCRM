import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { api, type MsgTemplate } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { EmailBuilder } from "@/pages/EmailBuilder";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

// TemplateDetail dispatches: email templates open the visual block builder;
// SMS/Slack use the simple text editor.
export function TemplateDetail() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["template", id], queryFn: () => api.comms.getTemplate(id) });
  if (q.isLoading || !q.data) {
    return <DetailShell backTo="/comms" backLabel="Communications" title="Template" loading>{null}</DetailShell>;
  }
  if (q.data.channel === "email") return <EmailBuilder template={q.data} />;
  return <SimpleEditor template={q.data} />;
}

function SimpleEditor({ template }: { template: MsgTemplate }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState(template.name);
  const [body, setBody] = useState(template.body);

  useEffect(() => { setName(template.name); setBody(template.body); }, [template]);

  const save = useMutation({
    mutationFn: () => api.comms.updateTemplate(template.id, { name, body }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["template", template.id] }); qc.invalidateQueries({ queryKey: ["templates"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const remove = useMutation({
    mutationFn: () => api.comms.deleteTemplate(template.id),
    onSuccess: () => { toast.success("Deleted"); navigate("/comms"); },
  });

  return (
    <DetailShell
      backTo="/comms"
      backLabel="Communications"
      title={template.name}
      badge={{ label: template.channel, variant: "secondary" }}
      actions={
        <>
          <Button variant="outline" onClick={() => remove.mutate()}><Trash2 className="h-4 w-4" /> Delete</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
        </>
      }
    >
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Message</CardTitle>
          <CardDescription>{template.channel.toUpperCase()} · supports {"{{first_name}}"} tokens</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Body</Label><Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} /></div>
        </CardContent>
      </Card>
    </DetailShell>
  );
}
