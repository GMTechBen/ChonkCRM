import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const priorityVariant: Record<string, "destructive" | "warning" | "muted"> = { high: "destructive", normal: "warning", low: "muted" };

// ContactTasks: quick-add + list of a contact's tasks on the 360 profile.
export function ContactTasks({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["contact-tasks", contactId], queryFn: () => api.tasks.forContact(contactId) });
  const [title, setTitle] = useState("");
  const inv = () => { qc.invalidateQueries({ queryKey: ["contact-tasks", contactId] }); qc.invalidateQueries({ queryKey: ["task-counts"] }); };
  const add = useMutation({ mutationFn: () => api.tasks.create({ title, contact_id: contactId }), onSuccess: () => { setTitle(""); inv(); } });
  const done = useMutation({ mutationFn: (id: string) => api.tasks.complete(id), onSuccess: inv });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Tasks</CardTitle></CardHeader>
      <CardContent>
        <div className="mb-3 flex gap-1">
          <Input className="h-8" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task…"
            onKeyDown={(e) => e.key === "Enter" && title && add.mutate()} />
          <Button size="sm" disabled={!title || add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" /></Button>
        </div>
        {q.data?.length ? (
          <ul className="space-y-1">
            {q.data.map((t) => {
              const complete = t.status !== "open";
              return (
                <li key={t.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={complete} onCheckedChange={() => !complete && done.mutate(t.id)} />
                  <span className={cn("flex-1", complete && "text-muted-foreground line-through")}>{t.title}</span>
                  {t.priority !== "normal" && <Badge variant={priorityVariant[t.priority]} dot className="capitalize">{t.priority}</Badge>}
                  {t.due_date && <span className="text-xs text-muted-foreground">{new Date(t.due_date).toLocaleDateString()}</span>}
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No tasks</p>}
      </CardContent>
    </Card>
  );
}
