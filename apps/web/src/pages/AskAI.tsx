import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

// AskAI: natural-language "ask your CRM" + semantic contact search. Both are
// retrieval-backed (pgvector, or keyword fallback) and answered through the
// OpenAI-compatible endpoint; they degrade to a clear hint when AI is off.
export function AskAI() {
  const [question, setQuestion] = useState("");
  const ask = useMutation({ mutationFn: (q: string) => api.ai.ask(q) });
  const [term, setTerm] = useState("");
  const search = useMutation({ mutationFn: (q: string) => api.ai.search(q, 10) });
  const reindex = useMutation({ mutationFn: () => api.ai.reindexContacts() });

  const hint = (e: unknown) =>
    e instanceof Error && /not configured|503/i.test(e.message)
      ? "AI endpoint not configured. Set AI_BASE_URL / AI_API_KEY on the API."
      : e instanceof Error ? e.message : "Failed";

  return (
    <Layout>
      <PageHeader title="Ask AI" description="Natural-language questions & semantic search"
        actions={
          <Button variant="outline" onClick={() => reindex.mutate()} disabled={reindex.isPending}>
            <RefreshCw className="h-4 w-4" /> {reindex.isPending ? "Indexing…" : "Rebuild search index"}
          </Button>
        } />
      {reindex.data && <p className="mb-4 text-sm text-emerald-600">Indexed {reindex.data.indexed} contacts.</p>}
      {reindex.error && <p className="mb-4 text-sm text-muted-foreground">{hint(reindex.error)}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">Ask your CRM</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask.mutate(question); }} className="flex gap-2">
              <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Who are our lapsed major donors in the Methow?" />
              <Button type="submit" disabled={ask.isPending || !question.trim()}>{ask.isPending ? "…" : "Ask"}</Button>
            </form>
            {ask.data && (
              <div className="mt-4">
                <p className="whitespace-pre-wrap rounded-md bg-accent/50 p-3 text-sm">{ask.data.answer}</p>
                {ask.data.sources?.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Sources</p>
                    <ul className="space-y-1 text-sm">
                      {ask.data.sources.map((h) => (
                        <li key={h.contact_id}>
                          <Link to={`/contacts/${h.contact_id}`} className="text-primary hover:underline">{h.display_name}</Link>
                          <span className="text-muted-foreground"> · {h.snippet}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {ask.error && <p className="mt-3 text-sm text-muted-foreground">{hint(ask.error)}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">Semantic contact search</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={(e) => { e.preventDefault(); if (term.trim()) search.mutate(term); }} className="flex gap-2">
              <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="certified sawyers who volunteer on trail days" />
              <Button type="submit" disabled={search.isPending || !term.trim()}>{search.isPending ? "…" : "Search"}</Button>
            </form>
            {search.data && (
              <ul className="mt-4 space-y-2">
                {search.data.map((h) => (
                  <li key={h.contact_id} className="rounded-md border p-2">
                    <div className="flex items-center justify-between">
                      <Link to={`/contacts/${h.contact_id}`} className="text-sm font-medium text-primary hover:underline">{h.display_name}</Link>
                      <span className="text-xs text-muted-foreground">{h.distance.toFixed(3)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">{h.snippet}</p>
                  </li>
                ))}
                {search.data.length === 0 && <li className="text-sm text-muted-foreground">No matches.</li>}
              </ul>
            )}
            {search.error && <p className="mt-3 text-sm text-muted-foreground">{hint(search.error)}</p>}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
