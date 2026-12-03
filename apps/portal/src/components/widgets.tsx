import type { Stats, ContentItem, ContentSection } from "../lib/api";
import { money } from "../lib/api";
import { Wrench, Award, Ticket, HeartHandshake, Calendar, Zap, Gift, Medal, Star, Sparkles, type LucideIcon } from "lucide-react";

// The catalog of stackable widgets a member can add to their dashboard.
// `icon` is a lucide component (null for the brand-cat "level" widget, which keeps its 🐈).
export const WIDGET_CATALOG: { key: string; label: string; icon: LucideIcon | null }[] = [
  { key: "level", label: "Level & progress", icon: null },
  { key: "hours", label: "Volunteer hours", icon: Wrench },
  { key: "badges", label: "Badges", icon: Award },
  { key: "membership", label: "Membership", icon: Ticket },
  { key: "giving", label: "Giving", icon: HeartHandshake },
  { key: "events", label: "Events", icon: Calendar },
  { key: "skills", label: "Skills & certs", icon: Zap },
  { key: "perks", label: "Member perks", icon: Gift },
];

// A tinted medal (or star, for the "special" tier) for a badge tier.
function TierIcon({ tier, className = "h-4 w-4" }: { tier: string; className?: string }) {
  const tint: Record<string, string> = { bronze: "#CD7F32", silver: "#9CA3AF", gold: "#D4A017" };
  if (tier === "special") return <Star className={className} color="#D4A017" />;
  return <Medal className={className} color={tint[tier] ?? "#CD7F32"} />;
}
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export interface WidgetData {
  stats: Stats;
  content: ContentItem[];
  sections: ContentSection[];
}

// Widget renders a single dashboard widget by key. Returns null when a widget has
// nothing to show (e.g. no perks available) so the grid stays tidy.
export function Widget({ id, data }: { id: string; data: WidgetData }) {
  const s = data.stats;
  switch (id) {
    case "level":
      return (
        <Card className="accent-grad text-white" span2>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-white/70">Community level</p>
              <p className="mt-1 text-3xl font-bold">{s.level}</p>
            </div>
            <div className="text-4xl">🐈</div>
          </div>
          <div className="mt-4">
            <div className="flex justify-between text-sm text-white/80">
              <span>{s.points} pts</span>
              {s.next_level_points > 0 && <span>{s.next_level_points - s.points} to next</span>}
            </div>
            {s.next_level_points > 0 && (
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, Math.round((s.points / s.next_level_points) * 100))}%` }} />
              </div>
            )}
          </div>
        </Card>
      );

    case "hours":
      return (
        <Card>
          <WidgetHead icon={Wrench} label="Volunteer hours" />
          <p className="mt-1 text-4xl font-bold accent-text">{s.volunteer_hours}</p>
          <p className="text-sm text-slate-500">{s.trail_days} cuddle shift{s.trail_days === 1 ? "" : "s"}{s.upcoming_shifts ? ` · ${s.upcoming_shifts} upcoming` : ""}</p>
        </Card>
      );

    case "giving":
      return (
        <Card>
          <WidgetHead icon={HeartHandshake} label="Giving" />
          <p className="mt-1 text-4xl font-bold accent-text">{money(s.giving_lifetime_cents)}</p>
          <p className="text-sm text-slate-500">
            {s.gift_count} gift{s.gift_count === 1 ? "" : "s"}
            {s.giving_ytd_cents > 0 ? ` · ${money(s.giving_ytd_cents)} this year` : ""}
            {s.recurring_active ? <> · monthly donor <Sparkles className="inline h-4 w-4 align-text-bottom" /></> : ""}
          </p>
        </Card>
      );

    case "events":
      return (
        <Card>
          <WidgetHead icon={Calendar} label="Events" />
          <p className="mt-1 text-4xl font-bold accent-text">{s.events_attended}</p>
          <p className="text-sm text-slate-500">attended{s.events_upcoming ? ` · ${s.events_upcoming} upcoming` : ""}</p>
        </Card>
      );

    case "membership":
      return (
        <Card>
          <WidgetHead icon={Ticket} label="Membership" />
          <p className="mt-1 text-2xl font-bold text-slate-900">{s.membership_status ? cap(s.membership_status) : "Not a member"}</p>
          <p className="text-sm text-slate-500">
            {s.membership_tier ? cap(s.membership_tier) : "Join to unlock member perks"}
            {s.days_to_expiry != null ? ` · ${s.days_to_expiry} days left` : ""}
          </p>
        </Card>
      );

    case "badges":
      return (
        <Card span2>
          <WidgetHead icon={Award} label={`Badges (${s.badges.length})`} />
          {s.badges.length ? (
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {s.badges.map((b) => (
                <div key={b.slug} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/60 p-2.5" title={b.description}>
                  <TierIcon tier={b.tier} className="h-5 w-5" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{b.name}</p>
                    <p className="text-[11px] capitalize text-slate-400">{b.tier}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : <Empty>Volunteer, give, or attend an event to earn your first badge!</Empty>}
        </Card>
      );

    case "skills": {
      if (!s.skills.length && !s.certifications.length) return null;
      return (
        <Card span2>
          <WidgetHead icon={Zap} label="Skills & certifications" />
          <div className="mt-2 flex flex-wrap gap-2">
            {s.skills.map((sk) => <span key={sk} className="rounded-full accent-soft-bg accent-text px-3 py-1 text-xs font-medium">{sk}</span>)}
            {s.certifications.map((c) => (
              <span key={c.name} className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
                {c.name}{c.expires_at ? ` · exp ${c.expires_at.slice(0, 7)}` : ""}
              </span>
            ))}
          </div>
        </Card>
      );
    }

    case "perks": {
      const items = data.content;
      if (!items.length) return null;
      const label = (k: string) => data.sections.find((x) => x.key === k)?.label ?? cap(k);
      return (
        <Card span2>
          <WidgetHead icon={Gift} label="Member perks & resources" />
          <div className="mt-2 space-y-2">
            {items.slice(0, 6).map((it) => (
              <div key={it.id} className="rounded-xl border border-slate-200 bg-white/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-slate-900">{it.title}</p>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase text-slate-500">{label(it.section)}</span>
                </div>
                {it.summary && <p className="mt-0.5 text-sm text-slate-500">{it.summary}</p>}
              </div>
            ))}
          </div>
        </Card>
      );
    }

    default:
      return null;
  }
}

function Card({ children, span2, className = "" }: { children: React.ReactNode; span2?: boolean; className?: string }) {
  return <div className={`card p-5 ${span2 ? "sm:col-span-2" : ""} ${className}`}>{children}</div>;
}
function WidgetHead({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex items-center gap-2 text-slate-400">
      <Icon className="h-5 w-5" />
      <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
    </div>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-sm text-slate-400">{children}</p>;
}
