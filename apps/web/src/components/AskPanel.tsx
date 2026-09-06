import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, X, ArrowUp, Search, ChevronDown, User, RotateCcw, Database, AtSign } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type AskContext = { id: string; name: string } | null;

type Source = { contact_id: string; display_name: string; snippet: string };
type Msg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; sources?: Source[]; sql?: string; rowCount?: number; error?: boolean };

const GLOBAL_SUGGESTIONS = [
  "Summarize giving over the last 90 days",
  "Which chapters have the most contacts?",
  "How many active members and recurring donors do we have?",
];
const contactSuggestions = (name: string) => [
  `Summarize ${name} as a donor`,
  `Draft a warm thank-you email to ${name}`,
  `When did ${name} last give, and how much?`,
];

function aiHint(e: unknown) {
  return e instanceof Error && /not configured|503/i.test(e.message)
    ? "The AI endpoint isn't configured yet. Set AI_BASE_URL / AI_API_KEY on the API to enable this."
    : e instanceof Error ? e.message : "Something went wrong.";
}

/** Attio-style docked assistant. Reuses the RAG /ai/ask endpoint; degrades
 *  gracefully with a clear hint when no AI provider is configured. */
export function AskPanel({ open, onClose, context }: { open: boolean; onClose: () => void; context?: AskContext }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Bumped on reset so a response from an in-flight request is ignored.
  const genRef = useRef(0);

  function reset() {
    genRef.current++;
    setMessages([]);
    setInput("");
    setPending(false);
    inputRef.current?.focus();
  }

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pending]);

  async function send(q: string) {
    const question = q.trim();
    if (!question || pending) return;
    const gen = genRef.current;
    setMessages((m) => [...m, { role: "user", content: question }]);
    setInput("");
    setPending(true);
    try {
      const res = await api.ai.ask(question, context?.id);
      if (genRef.current !== gen) return; // reset while awaiting — drop stale answer
      setMessages((m) => [...m, { role: "assistant", content: res.answer, sources: res.sources, sql: res.sql, rowCount: res.row_count }]);
    } catch (e) {
      if (genRef.current !== gen) return;
      setMessages((m) => [...m, { role: "assistant", content: aiHint(e), error: true }]);
    } finally {
      if (genRef.current === gen) setPending(false);
    }
  }

  return (
    <>
      {/* Mobile-only scrim; on desktop the panel is docked and non-blocking */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/20 transition-opacity md:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={onClose}
      />
      <aside
        className={cn(
          "fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l bg-card shadow-lg transition-transform duration-200 ease-out sm:w-[400px]",
          open ? "translate-x-0" : "translate-x-full",
        )}
        aria-hidden={!open}
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span className="text-sm font-semibold">Ask AI</span>
          <button
            onClick={reset}
            disabled={messages.length === 0 && input === "" && !pending}
            title="New chat"
            className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New chat</span>
          </button>
          <button
            onClick={onClose}
            title="Close"
            className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Record scope indicator */}
        {context && (
          <div className="flex shrink-0 items-center gap-1.5 border-b bg-muted/40 px-4 py-1.5 text-xs">
            <AtSign className="h-3.5 w-3.5 text-brand" />
            <span className="text-muted-foreground">Focused on</span>
            <span className="font-medium">{context.name}</span>
          </div>
        )}

        {/* Conversation */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted">
                <Sparkles className="h-5 w-5 text-muted-foreground" />
              </span>
              <p className="mt-3 text-sm font-medium">
                {context ? `Ask about ${context.name}` : "Ask anything about your CRM"}
              </p>
              <p className="mt-1 max-w-[15rem] text-xs text-muted-foreground">
                {context
                  ? "Summarize this donor, draft outreach, or dig into their giving."
                  : "Search records, summarize activity, and surface donors in plain language."}
              </p>
              <div className="mt-5 w-full space-y-1.5">
                {(context ? contactSuggestions(context.name) : GLOBAL_SUGGESTIONS).map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="flex w-full items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-accent"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm">{m.content}</div>
                  </div>
                ) : (
                  <AssistantMessage key={i} msg={m} />
                ),
              )}
              {pending && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse" /> Thinking…
                </div>
              )}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t p-3">
          <div className="flex items-end gap-2 rounded-xl border bg-card px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder="Ask anything…"
              className="max-h-32 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <Button
              size="icon"
              className="h-7 w-7 shrink-0 rounded-lg"
              disabled={!input.trim() || pending}
              onClick={() => send(input)}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          </div>
          <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">
            AI can make mistakes. Verify important details.
          </p>
        </div>
      </aside>
    </>
  );
}

function AssistantMessage({ msg }: { msg: Extract<Msg, { role: "assistant" }> }) {
  const [showSources, setShowSources] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const sources = msg.sources ?? [];
  return (
    <div className="space-y-2">
      {msg.sql && (
        <div>
          <button
            onClick={() => setShowSql((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Database className="h-3 w-3" />
            SQL query executed · {msg.rowCount ?? 0} {msg.rowCount === 1 ? "row" : "rows"}
            <ChevronDown className={cn("h-3 w-3 transition-transform", showSql && "rotate-180")} />
          </button>
          {showSql && (
            <pre className="mt-1 overflow-x-auto rounded-lg border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
              {msg.sql}
            </pre>
          )}
        </div>
      )}
      {sources.length > 0 && (
        <button
          onClick={() => setShowSources((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <Search className="h-3 w-3" />
          Searched your CRM · {sources.length} {sources.length === 1 ? "record" : "records"}
          <ChevronDown className={cn("h-3 w-3 transition-transform", showSources && "rotate-180")} />
        </button>
      )}
      {showSources && sources.length > 0 && (
        <div className="space-y-1">
          {sources.map((s) => (
            <Link
              key={s.contact_id}
              to={`/contacts/${s.contact_id}`}
              className="flex items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-xs transition-colors hover:bg-accent"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted">
                <User className="h-3 w-3 text-muted-foreground" />
              </span>
              <span className="font-medium">{s.display_name}</span>
              <span className="truncate text-muted-foreground">{s.snippet}</span>
            </Link>
          ))}
        </div>
      )}
      <div
        className={cn(
          "whitespace-pre-wrap text-sm leading-relaxed",
          msg.error && "text-muted-foreground",
        )}
      >
        {msg.content}
      </div>
    </div>
  );
}
