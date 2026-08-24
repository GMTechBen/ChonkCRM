import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Layout } from "../components/Layout";

// AskAI is the natural-language "ask your CRM" surface plus a semantic contact
// search. Both are retrieval-backed by pgvector and answered through the
// OpenAI-compatible endpoint; they degrade to a clear hint when AI is off.
export function AskAI() {
  const [question, setQuestion] = useState("");
  const ask = useMutation({ mutationFn: (q: string) => api.ai.ask(q) });

  const [term, setTerm] = useState("");
  const search = useMutation({ mutationFn: (q: string) => api.ai.search(q, 10) });
  const reindex = useMutation({ mutationFn: () => api.ai.reindexContacts() });

  const disabledHint = (e: unknown) =>
    e instanceof Error && /not configured|503/i.test(e.message)
      ? "AI endpoint not configured. Set AI_BASE_URL / AI_API_KEY on the API."
      : e instanceof Error
        ? e.message
        : "Failed";

  return (
    <Layout>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-2xl font-semibold text-slate-900">Ask AI</h2>
        <button
          onClick={() => reindex.mutate()}
          disabled={reindex.isPending}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          {reindex.isPending ? "Indexing…" : "Rebuild search index"}
        </button>
      </div>
      {reindex.data && (
        <p className="mb-4 text-sm text-emerald-700">Indexed {reindex.data.indexed} contacts.</p>
      )}
      {reindex.error && <p className="mb-4 text-sm text-slate-400">{disabledHint(reindex.error)}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Ask your CRM */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Ask your CRM</h3>
          <form
            onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask.mutate(question); }}
            className="flex gap-2"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Who are our lapsed major donors in the Methow?"
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={ask.isPending || !question.trim()}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {ask.isPending ? "…" : "Ask"}
            </button>
          </form>
          {ask.data && (
            <div className="mt-4">
              <p className="whitespace-pre-wrap rounded-md bg-indigo-50 p-3 text-sm text-slate-700">{ask.data.answer}</p>
              {ask.data.sources?.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">Sources</p>
                  <ul className="space-y-1 text-sm">
                    {ask.data.sources.map((h) => (
                      <li key={h.contact_id}>
                        <Link to={`/contacts/${h.contact_id}`} className="text-blue-700 hover:underline">{h.display_name}</Link>
                        <span className="text-slate-400"> · {h.snippet}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {ask.error && <p className="mt-3 text-sm text-slate-400">{disabledHint(ask.error)}</p>}
        </section>

        {/* Semantic search */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Semantic contact search</h3>
          <form
            onSubmit={(e) => { e.preventDefault(); if (term.trim()) search.mutate(term); }}
            className="flex gap-2"
          >
            <input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="e.g. certified sawyers who volunteer on trail days"
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={search.isPending || !term.trim()}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {search.isPending ? "…" : "Search"}
            </button>
          </form>
          {search.data && (
            <ul className="mt-4 space-y-2">
              {search.data.map((h) => (
                <li key={h.contact_id} className="rounded-md border border-slate-100 p-2">
                  <div className="flex items-center justify-between">
                    <Link to={`/contacts/${h.contact_id}`} className="text-sm font-medium text-blue-700 hover:underline">{h.display_name}</Link>
                    <span className="text-xs text-slate-400">{h.distance.toFixed(3)}</span>
                  </div>
                  <p className="text-xs text-slate-500">{h.snippet}</p>
                </li>
              ))}
              {search.data.length === 0 && <li className="text-sm text-slate-400">No matches.</li>}
            </ul>
          )}
          {search.error && <p className="mt-3 text-sm text-slate-400">{disabledHint(search.error)}</p>}
        </section>
      </div>
    </Layout>
  );
}
