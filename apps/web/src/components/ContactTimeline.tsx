import { Link } from "react-router-dom";
import {
  DollarSign, IdCard, FileText, Phone, Users, Mail, MailOpen, MessageSquare, Calendar, CheckSquare,
  UserPlus, PencilLine, Trash2, GitMerge, History, Activity as ActivityIcon,
} from "lucide-react";
import {
  money, type Order, type Membership, type Note, type Activity,
  type Registration, type EmailSend, type SmsSend, type Task, type ContactHistoryEntry,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type Item = {
  key: string;
  date: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string; // "text-… bg-…" for the node
  title: string;
  sub?: string;
  details?: string[]; // e.g. audit field changes ("Email: a → b")
  to?: string;
};

const actIcon: Record<string, React.ComponentType<{ className?: string }>> = {
  call: Phone,
  meeting: Users,
  email: Mail,
  note: FileText,
};

const auditMeta: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string; color: string }> = {
  create: { icon: UserPlus, label: "Contact created", color: "text-emerald-600 bg-emerald-50" },
  update: { icon: PencilLine, label: "Contact updated", color: "text-amber-600 bg-amber-50" },
  delete: { icon: Trash2, label: "Contact deleted", color: "text-rose-600 bg-rose-50" },
  erase: { icon: Trash2, label: "PII erased", color: "text-rose-600 bg-rose-50" },
  merge: { icon: GitMerge, label: "Merged duplicate", color: "text-violet-600 bg-violet-50" },
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const prettyField = (f: string) => cap(f.replace(/_/g, " "));

function fmtVal(v: unknown): string {
  if (v === null || v === undefined || v === "") return "∅";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  if (typeof v === "object") return "…";
  return String(v);
}

// ContactTimeline merges every kind of record touch — gifts, memberships, event
// registrations, emails, tasks, logged interactions, and field-level change
// history — into one chronological "Universal Context" feed, newest first.
export function ContactTimeline({
  gifts,
  memberships,
  notes,
  activities,
  registrations = [],
  emails = [],
  sms = [],
  tasks = [],
  history = [],
}: {
  gifts: Order[];
  memberships: Membership[];
  notes: Note[];
  activities: Activity[];
  registrations?: Registration[];
  emails?: EmailSend[];
  sms?: SmsSend[];
  tasks?: Task[];
  history?: ContactHistoryEntry[];
}) {
  const items: Item[] = [];

  for (const o of gifts) {
    items.push({
      key: `g${o.id}`,
      date: o.created_at,
      icon: DollarSign,
      color: "text-emerald-600 bg-emerald-50",
      title: `Gift · ${money(o.total_cents, o.currency)}`,
      sub: [o.payments?.[0]?.method, o.status.replace("_", " ")].filter(Boolean).join(" · "),
      to: `/orders/${o.id}`,
    });
  }
  for (const m of memberships) {
    const d = m.join_date ?? m.start_date;
    if (!d) continue;
    items.push({
      key: `m${m.id}`,
      date: d,
      icon: IdCard,
      color: "text-blue-600 bg-blue-50",
      title: `Membership · ${m.type_name}`,
      sub: m.status,
      to: `/memberships/${m.id}`,
    });
  }
  for (const r of registrations) {
    items.push({
      key: `r${r.id}`,
      date: r.checked_in_at ?? r.created_at ?? "",
      icon: Calendar,
      color: "text-orange-600 bg-orange-50",
      title: `Event · ${r.contact_name ?? "Registered"}`,
      sub: [r.status, r.checked_in_at ? "checked in" : null].filter(Boolean).join(" · "),
      to: `/events/${r.event_id}`,
    });
  }
  for (const e of emails) {
    const engagement = [
      e.bounced ? "bounced" : null,
      e.unsubbed ? "unsubscribed" : null,
      e.clicked_at ? "clicked" : e.opened_at ? "opened" : null,
    ].filter(Boolean);
    items.push({
      key: `e${e.id}`,
      date: e.created_at,
      icon: e.opened_at || e.clicked_at ? MailOpen : Mail,
      color: e.bounced ? "text-rose-600 bg-rose-50" : "text-sky-600 bg-sky-50",
      title: `Email · ${e.subject || "(no subject)"}`,
      sub: [e.status, ...engagement].filter(Boolean).join(" · "),
    });
  }
  for (const m of sms) {
    items.push({
      key: `sms${m.id}`,
      date: m.created_at,
      icon: MessageSquare,
      color: "text-teal-600 bg-teal-50",
      title: `SMS · ${m.body.length > 60 ? m.body.slice(0, 60) + "…" : m.body}`,
      sub: m.status,
    });
  }
  for (const t of tasks) {
    items.push({
      key: `t${t.id}`,
      date: t.completed_at ?? t.created_at,
      icon: CheckSquare,
      color: "text-slate-600 bg-slate-100",
      title: `Task · ${t.title}`,
      sub: t.completed_at ? "completed" : t.status,
    });
  }
  for (const n of notes) {
    items.push({
      key: `n${n.id}`,
      date: n.created_at,
      icon: FileText,
      color: "text-muted-foreground bg-muted",
      title: "Note",
      sub: n.body,
    });
  }
  for (const a of activities) {
    const Ic = actIcon[a.type] ?? ActivityIcon;
    items.push({
      key: `a${a.id}`,
      date: a.occurred_at,
      icon: Ic,
      color: "text-violet-600 bg-violet-50",
      title: a.subject ? `${cap(a.type)} · ${a.subject}` : cap(a.type),
      sub: a.body,
    });
  }
  history.forEach((h, i) => {
    const meta = auditMeta[h.action] ?? { icon: History, label: cap(h.action), color: "text-muted-foreground bg-muted" };
    const details = h.changes
      ? Object.entries(h.changes)
          .slice(0, 6)
          .map(([field, ch]) => `${prettyField(field)}: ${fmtVal(ch.from)} → ${fmtVal(ch.to)}`)
      : undefined;
    items.push({
      key: `h${i}`,
      date: h.at,
      icon: meta.icon,
      color: meta.color,
      title: meta.label,
      sub: `by ${h.actor}`,
      details,
    });
  });

  items.sort((x, y) => (x.date < y.date ? 1 : -1));

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">No activity yet</p>;
  }

  return (
    <ol className="relative space-y-4">
      {/* connecting rail, centered under the 24px node column; masked by node rings */}
      <span className="absolute bottom-3 left-3 top-3 w-px bg-border" aria-hidden="true" />
      {items.map((it) => {
        const Ic = it.icon;
        const body = (
          <>
            <p className="text-sm font-medium">{it.title}</p>
            {it.sub && <p className="truncate text-xs text-muted-foreground">{it.sub}</p>}
            {it.details && it.details.length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {it.details.map((d, i) => (
                  <li key={i} className="truncate text-xs text-muted-foreground">
                    {d}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-0.5 text-[11px] text-muted-foreground">{fmtDate(it.date)}</p>
          </>
        );
        return (
          <li key={it.key} className="relative flex gap-3">
            <span
              className={cn(
                "z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-4 ring-card",
                it.color,
              )}
            >
              <Ic className="h-3 w-3" />
            </span>
            {it.to ? (
              <Link
                to={it.to}
                className="-mx-2 min-w-0 flex-1 rounded-md px-2 py-0.5 transition-colors hover:bg-muted/50"
              >
                {body}
              </Link>
            ) : (
              <div className="min-w-0 flex-1">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
