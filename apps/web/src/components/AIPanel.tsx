import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { api, money } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const tierVariant: Record<string, "success" | "default" | "warning" | "muted"> = {
  Champion: "success", Loyal: "default", Promising: "warning", Dormant: "muted", New: "muted",
};

// AIPanel: rule-based donor score (always) + LLM insights & email drafting.
// Degrades gracefully to a hint when no AI endpoint is configured (503).
export function AIPanel({ contactId }: { contactId: string }) {
  const score = useQuery({ queryKey: ["donor-score", contactId], queryFn: () => api.ai.donorScore(contactId) });
  const insights = useMutation({ mutationFn: () => api.ai.insights(contactId) });
  const [instruction, setInstruction] = useState("Write a warm thank-you for their support.");
  const draft = useMutation({ mutationFn: () => api.ai.draftEmail(contactId, instruction) });

  const aiOff = (e: unknown) => e instanceof Error && /not configured|503/i.test(e.message);
  const hint = (e: unknown) => (aiOff(e) ? "AI endpoint not configured (set AI_BASE_URL)." : String(e));
  const s = score.data;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-1.5 text-sm"><Sparkles className="h-4 w-4 text-primary" /> AI</CardTitle>
        {s && <Badge variant={tierVariant[s.tier] ?? "muted"} dot>{s.tier} · {s.score}/100</Badge>}
      </CardHeader>
      <CardContent>
        {s ? (
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Lifetime", money(s.lifetime_cents)],
              ["Gifts", String(s.gift_count)],
              ["Recency", s.recency_days == null ? "—" : `${s.recency_days}d`],
            ].map(([label, val]) => (
              <div key={label} className="rounded-md bg-muted/40 p-2">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
                <dd className="text-sm font-semibold">{val}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-sm text-muted-foreground">Loading score…</p>}

        <div className="mt-4">
          <Button variant="outline" size="sm" onClick={() => insights.mutate()} disabled={insights.isPending}>
            {insights.isPending ? "Thinking…" : <span className="inline-flex items-center gap-1.5"><Sparkles className="h-4 w-4" /> Generate insights</span>}
          </Button>
          {insights.data && <p className="mt-2 whitespace-pre-wrap rounded-md bg-accent/50 p-3 text-sm">{insights.data.insights}</p>}
          {insights.error && <p className="mt-2 text-xs text-muted-foreground">{hint(insights.error)}</p>}
        </div>

        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Draft an email</label>
          <Textarea value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2} placeholder="Instruction, e.g. invite them to the Catnip Gardens adoption fair" />
          <Button size="sm" className="mt-1" onClick={() => draft.mutate()} disabled={draft.isPending || !instruction.trim()}>
            {draft.isPending ? "Drafting…" : "Draft email"}
          </Button>
          {draft.data && (
            <div className="mt-2 rounded-md border p-3">
              {draft.data.subject && <p className="text-sm font-semibold">{draft.data.subject}</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{draft.data.body}</p>
            </div>
          )}
          {draft.error && <p className="mt-2 text-xs text-muted-foreground">{hint(draft.error)}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
