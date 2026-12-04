import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileQuestion, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";

// PublicContent renders a single admin-authored public CMS page. The content
// `body` JSONB is stored as `{ markdown: string }` (see the admin Content
// editor), so we render it with a small built-in markdown renderer — no extra
// dependency. Unknown/empty bodies degrade to just the title + summary.
export function PublicContent() {
  const { slug = "" } = useParams();
  const item = useQuery({
    queryKey: ["public-content", slug],
    queryFn: () => api.publicContentItem(slug),
    retry: false,
  });

  if (item.isLoading) {
    return (
      <PublicShell wide>
        <div className="animate-pulse space-y-3">
          <div className="h-7 w-2/3 rounded bg-muted" />
          <div className="h-4 w-1/2 rounded bg-muted" />
          <div className="h-32 w-full rounded bg-muted" />
        </div>
      </PublicShell>
    );
  }

  if (item.isError || !item.data) {
    return (
      <PublicShell wide>
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <FileQuestion className="h-12 w-12 text-muted-foreground" />
          <h2 className="text-xl font-semibold">Page not found</h2>
          <p className="text-sm text-muted-foreground">
            This page may have been unpublished or the link is incorrect.
          </p>
          <Link to="/e" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
            <ArrowLeft className="h-4 w-4" /> Back to events
          </Link>
        </div>
      </PublicShell>
    );
  }

  const d = item.data;
  const markdown = typeof d.body?.markdown === "string" ? (d.body.markdown as string) : "";

  return (
    <PublicShell wide>
      <article className="space-y-4">
        {d.section_label && (
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{d.section_label}</div>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{d.title}</h1>
        {d.summary && <p className="text-base text-muted-foreground">{d.summary}</p>}
        {d.hero_image_url && (
          <img src={d.hero_image_url} alt="" className="w-full rounded-lg border object-cover" />
        )}
        {markdown ? <Markdown source={markdown} /> : null}
      </article>
    </PublicShell>
  );
}

// Markdown renders a safe subset of markdown (headings, bold, italic, links,
// unordered lists, paragraphs) without introducing a dependency. Inline HTML is
// never interpreted — text is emitted as React children, so it is escaped.
function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const nodes: React.ReactNode[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let key = 0;

  const flushPara = () => {
    if (para.length) {
      nodes.push(<p key={key++} className="leading-relaxed text-foreground/90">{inline(para.join(" "))}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      nodes.push(
        <ul key={key++} className="list-disc space-y-1 pl-6 text-foreground/90">
          {list.map((li, i) => <li key={i}>{inline(li)}</li>)}
        </ul>,
      );
      list = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); flushList(); continue; }

    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      flushPara(); flushList();
      const level = h[1].length;
      const text = inline(h[2]);
      if (level === 1) nodes.push(<h1 key={key++} className="text-xl font-semibold">{text}</h1>);
      else if (level === 2) nodes.push(<h2 key={key++} className="text-lg font-semibold">{text}</h2>);
      else nodes.push(<h3 key={key++} className="text-base font-semibold">{text}</h3>);
      continue;
    }

    const li = /^[-*]\s+(.*)$/.exec(line);
    if (li) { flushPara(); list.push(li[1]); continue; }

    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();

  return <div className="space-y-3">{nodes}</div>;
}

// inline parses **bold**, *italic*, and [text](url) links within a line, emitting
// escaped React children. Only http(s) and relative links are rendered as anchors.
function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>);
    else if (m[2] !== undefined) out.push(<em key={k++}>{m[2]}</em>);
    else if (m[3] !== undefined) {
      const href = m[4];
      const safe = /^(https?:\/\/|\/)/i.test(href);
      out.push(
        safe
          ? <a key={k++} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">{m[3]}</a>
          : m[3],
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
