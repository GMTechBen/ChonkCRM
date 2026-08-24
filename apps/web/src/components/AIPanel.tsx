import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, money } from "../lib/api";

const tierColor: Record<string, string> = {
  Champion: "bg-emerald-100 text-emerald-800",
  Loyal: "bg-blue-100 text-blue-800",
  Promising: "bg-amber-100 text-amber-800",
  Dormant: "bg-slate-200 text-slate-600",
  New: "bg-slate-100 text-slate-500",
};

// AIPanel shows the rule-based donor score (always available) plus LLM-backed
// insights and email drafting. The LLM features degrade gracefully to a hint
// when no AI endpoint is configured (the API returns 503).
export function AIPanel({ contactId }: { contactId: string }) {
  const score = useQuery({
    queryKey: ["donor-score", contactId],
    queryFn: () => api.ai.donorScore(contactId),
  });

  const insights = useMutation({ mutationFn: () => api.ai.insights(contactId) });
  const [instruction, setInstruction] = useState("Write a warm thank-you for their support.");
  const draft = useMutation({ mutationFn: () => api.ai.draftEmail(contactId, instruction) });

  const aiDisabled = (e: unknown) =>
    e instanceof Error && /not configured|503/i.test(e.message);

  const s = score.data;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">AI</h3>
        {s && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tierColor[s.tier] ?? "bg-slate-100 text-slate-600"}`}>
            {s.tier} · {s.score}/100
          </span>
        )}
      </div>

      {/* Donor score */}
      {s ? (
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md bg-slate-50 p-2">
            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Lifetime</dt>
            <dd className="text-sm font-semibold text-slate-800">{money(s.lifetime_cents)}</dd>
          </div>
          <div className="rounded-md bg-slate-50 p-2">
            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Gifts</dt>
            <dd className="text-sm font-semibold text-slate-800">{s.gift_count}</dd>
          </div>
          <div className="rounded-md bg-slate-50 p-2">
            <dt className="text-[10px] uppercase tracking-wide text-slate-400">Recency</dt>
            <dd className="text-sm font-semibold text-slate-800">
              {s.recency_days == null ? "—" : `${s.recency_days}d`}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-slate-400">Loading score…</p>
      )}

      {/* Insights */}
      <div className="mt-4">
        <button
          onClick={() => insights.mutate()}
          disabled={insights.isPending}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {insights.isPending ? "Thinking…" : "✨ Generate insights"}
        </button>
        {insights.data && (
          <p className="mt-2 whitespace-pre-wrap rounded-md bg-indigo-50 p-3 text-sm text-slate-700">
            {insights.data.insights}
          </p>
        )}
        {insights.error && (
          <p className="mt-2 text-xs text-slate-400">
            {aiDisabled(insights.error) ? "AI endpoint not configured (set AI_BASE_URL)." : String(insights.error)}
          </p>
        )}
      </div>

      {/* Draft email */}
      <div className="mt-4">
        <label className="mb-1 block text-xs font-medium text-slate-500">Draft an email</label>
        <textarea
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={2}
          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          placeholder="Instruction, e.g. invite them to the Methow trail day"
        />
        <button
          onClick={() => draft.mutate()}
          disabled={draft.isPending || !instruction.trim()}
          className="mt-1 rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          {draft.isPending ? "Drafting…" : "Draft email"}
        </button>
        {draft.data && (
          <div className="mt-2 rounded-md border border-slate-200 p-3">
            {draft.data.subject && (
              <p className="text-sm font-semibold text-slate-800">{draft.data.subject}</p>
            )}
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{draft.data.body}</p>
          </div>
        )}
        {draft.error && (
          <p className="mt-2 text-xs text-slate-400">
            {aiDisabled(draft.error) ? "AI endpoint not configured (set AI_BASE_URL)." : String(draft.error)}
          </p>
        )}
      </div>
    </div>
  );
}
