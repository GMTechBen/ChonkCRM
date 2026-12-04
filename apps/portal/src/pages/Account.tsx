import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, type DashboardConfig, type ProfileSettings, type CommPref, type RecurringPlan } from "../lib/api";
import { ACCENTS, accentVars } from "../lib/theme";
import { Widget, WIDGET_CATALOG, type WidgetData } from "../components/widgets";
import { Calendar, Sparkles, Gift, Globe, Link as LinkIcon, Mail, RefreshCw, Users } from "lucide-react";

// Renders a catalog entry's lucide icon, or the brand cat for the icon-less "level" widget.
function CatalogIcon({ entry, className }: { entry?: { icon: typeof Calendar | null }; className?: string }) {
  if (!entry) return null;
  if (!entry.icon) return <span aria-hidden>🐈</span>;
  const Icon = entry.icon;
  return <Icon className={className} />;
}

export function Account() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.stats });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  const content = useQuery({ queryKey: ["content"], queryFn: () => api.content() });
  const sections = useQuery({ queryKey: ["content-sections"], queryFn: api.contentSections });
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const giftCards = useQuery({ queryKey: ["portal-gift-cards"], queryFn: api.giftCards });

  const [cfg, setCfg] = useState<DashboardConfig>({ widgets: [], accent: "evergreen" });
  const [customizing, setCustomizing] = useState(false);
  useEffect(() => { if (dash.data) setCfg(dash.data); }, [dash.data]);

  const save = useMutation({
    mutationFn: (c: DashboardConfig) => api.saveDashboard(c),
    onSuccess: (c) => { setCfg(c); qc.invalidateQueries({ queryKey: ["dashboard"] }); setCustomizing(false); },
  });

  const data: WidgetData | null = useMemo(() => {
    if (!stats.data) return null;
    return { stats: stats.data, content: content.data ?? [], sections: sections.data ?? [] };
  }, [stats.data, content.data, sections.data]);

  const active = cfg.widgets.length ? cfg.widgets : WIDGET_CATALOG.map((w) => w.key);
  const inactive = WIDGET_CATALOG.filter((w) => !active.includes(w.key));

  const move = (i: number, dir: -1 | 1) => {
    const next = [...active];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setCfg({ ...cfg, widgets: next });
  };
  const remove = (key: string) => setCfg({ ...cfg, widgets: active.filter((k) => k !== key) });
  const add = (key: string) => setCfg({ ...cfg, widgets: [...active, key] });

  return (
    <div className="min-h-screen" style={accentVars(cfg.accent)}>
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="mb-5">
          <img src="/chonk-logo.svg" alt="Chonk CRM" className="h-16" />
        </div>
        {/* Hero */}
        <div className="card overflow-hidden">
          <div className="accent-grad px-6 py-8 text-white">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/20 text-3xl backdrop-blur">🐈</div>
                <div>
                  <p className="text-sm text-white/70">Welcome back,</p>
                  <h1 className="text-2xl font-bold">{me.data?.name ?? "…"}</h1>
                  {stats.data && (
                    <div className="mt-1 flex items-center gap-2 text-sm">
                      <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-semibold backdrop-blur">{stats.data.level}</span>
                      <span className="text-white/80">{stats.data.points} pts</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => nav("/events")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-medium backdrop-blur hover:bg-white/30">
                  <Calendar className="h-4 w-4" /> Events
                </button>
                <button onClick={() => nav("/family")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-medium backdrop-blur hover:bg-white/30">
                  <Users className="h-4 w-4" /> Family
                </button>
                <button onClick={() => setCustomizing((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-medium backdrop-blur hover:bg-white/30">
                  {customizing ? "Done" : <><Sparkles className="h-4 w-4" /> Customize</>}
                </button>
                <button onClick={() => { api.logout(); nav("/login"); }}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium backdrop-blur hover:bg-white/20">Sign out</button>
              </div>
            </div>
          </div>
        </div>

        {/* Customize panel */}
        {customizing && (
          <CustomizePanel
            cfg={cfg} setCfg={setCfg} active={active} inactive={inactive}
            move={move} remove={remove} add={add}
            onSave={() => save.mutate(cfg)} saving={save.isPending}
          />
        )}

        {/* Widget grid */}
        {data && (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {active.map((key) => <Widget key={key} id={key} data={data} />)}
          </div>
        )}

        {/* Gift cards */}
        {(giftCards.data?.length ?? 0) > 0 && (
          <div className="card mt-5 p-5">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><Gift className="h-5 w-5" /> Your gift cards</h2>
            <ul className="mt-3 space-y-2">
              {giftCards.data!.map((g) => (
                <li key={g.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <div>
                    <p className="font-mono text-xs text-slate-500">{g.code}</p>
                    <p className="text-xs text-slate-400">Good for {g.scope === "any" ? "anything" : g.scope}{g.expires_at ? ` · expires ${new Date(g.expires_at).toLocaleDateString()}` : ""}</p>
                  </div>
                  <span className="text-lg font-semibold tabular-nums text-slate-900">${(g.balance_cents / 100).toFixed(2)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <FamilyCard />

        <RecurringCard />

        <PreferencesCard />

        {/* Public profile settings (collapsible under customize) */}
        {customizing && profile.data && <ProfileCard initial={profile.data} />}

        <p className="mt-8 text-center text-xs text-slate-400">Chonk Cat Collective · Community</p>
      </div>
    </div>
  );
}

function CustomizePanel(props: {
  cfg: DashboardConfig; setCfg: (c: DashboardConfig) => void;
  active: string[]; inactive: typeof WIDGET_CATALOG;
  move: (i: number, d: -1 | 1) => void; remove: (k: string) => void; add: (k: string) => void;
  onSave: () => void; saving: boolean;
}) {
  const { cfg, setCfg, active, inactive, move, remove, add, onSave, saving } = props;
  const labelOf = (k: string) => WIDGET_CATALOG.find((w) => w.key === k);
  return (
    <div className="card mt-5 p-5">
      <h2 className="text-sm font-semibold text-slate-900">Make it yours</h2>

      {/* Accent picker */}
      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-400">Accent color</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {ACCENTS.map((a) => (
          <button key={a.key} title={a.label} onClick={() => setCfg({ ...cfg, accent: a.key })}
            className={`h-8 w-8 rounded-full ring-2 ring-offset-2 transition ${cfg.accent === a.key ? "ring-slate-900" : "ring-transparent"}`}
            style={{ backgroundColor: a.base }} />
        ))}
      </div>

      {/* Widget stack ordering */}
      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-400">Your widgets (drag order with arrows)</p>
      <div className="mt-2 space-y-1.5">
        {active.map((key, i) => (
          <div key={key} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <CatalogIcon entry={labelOf(key)} className="h-4 w-4 text-slate-500" />
            <span className="flex-1 text-sm text-slate-700">{labelOf(key)?.label ?? key}</span>
            <button onClick={() => move(i, -1)} disabled={i === 0} className="rounded px-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30">↑</button>
            <button onClick={() => move(i, 1)} disabled={i === active.length - 1} className="rounded px-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30">↓</button>
            <button onClick={() => remove(key)} className="rounded px-1.5 text-red-400 hover:text-red-600">✕</button>
          </div>
        ))}
      </div>

      {inactive.length > 0 && (
        <>
          <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-400">Add a widget</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {inactive.map((w) => (
              <button key={w.key} onClick={() => add(w.key)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-600 hover:border-slate-400">
                + <CatalogIcon entry={w} className="h-4 w-4" /> {w.label}
              </button>
            ))}
          </div>
        </>
      )}

      <button onClick={onSave} disabled={saving}
        className="accent-bg mt-5 rounded-lg px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
        {saving ? "Saving…" : "Save layout"}
      </button>
    </div>
  );
}

function ProfileCard({ initial }: { initial: ProfileSettings }) {
  const qc = useQueryClient();
  const [p, setP] = useState<ProfileSettings>(initial);
  const save = useMutation({
    mutationFn: (next: ProfileSettings) => api.updateProfile(next),
    onSuccess: (saved) => { setP(saved); qc.invalidateQueries({ queryKey: ["profile"] }); },
  });
  const set = (patch: Partial<ProfileSettings>) => setP({ ...p, ...patch });
  const shareUrl = p.public_slug ? `${location.origin}/u/${p.public_slug}` : "";

  return (
    <div className="card mt-4 p-5">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><Globe className="h-5 w-5" /> Public profile</h2>
      <p className="text-xs text-slate-500">Share your Chonk participation — only achievements you choose are shown, never personal or giving details.</p>

      <label className="mt-3 flex items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={p.is_public} onChange={(e) => set({ is_public: e.target.checked })} />
        Make my profile public & shareable
      </label>

      {p.is_public && (
        <div className="mt-3 space-y-3">
          <input value={p.display_name ?? ""} onChange={(e) => set({ display_name: e.target.value })}
            placeholder="Public display name" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
          <textarea value={p.bio ?? ""} onChange={(e) => set({ bio: e.target.value })} rows={2}
            placeholder="A short bio" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
          <div className="flex flex-wrap gap-4 text-sm text-slate-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={p.show_badges} onChange={(e) => set({ show_badges: e.target.checked })} /> Badges</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={p.show_hours} onChange={(e) => set({ show_hours: e.target.checked })} /> Hours</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={p.show_chapter} onChange={(e) => set({ show_chapter: e.target.checked })} /> Chapter</label>
          </div>
          {shareUrl && <ShareRow url={shareUrl} />}
        </div>
      )}

      <button onClick={() => save.mutate(p)} disabled={save.isPending}
        className="accent-bg mt-4 rounded-lg px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
        {save.isPending ? "Saving…" : "Save profile"}
      </button>
      {save.isSuccess && <span className="ml-3 text-xs accent-text">Saved ✓</span>}
    </div>
  );
}

export function ShareRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const text = encodeURIComponent("Check out my Chonk cat community profile!");
  const enc = encodeURIComponent(url);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={() => { navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-slate-400">
        {copied ? "Copied ✓" : <span className="inline-flex items-center gap-1.5"><LinkIcon className="h-4 w-4" /> Copy link</span>}
      </button>
      <a target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${text}&url=${enc}`}
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-slate-400">Share on X</a>
      <a target="_blank" rel="noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${enc}`}
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-slate-400">Facebook</a>
    </div>
  );
}

const PREF_TOPICS: { key: string; label: string }[] = [
  { key: "all", label: "All communications" },
  { key: "newsletter", label: "Newsletter" },
  { key: "events", label: "Events & rides" },
  { key: "fundraising", label: "Fundraising appeals" },
  { key: "volunteer", label: "Volunteer opportunities" },
];
const PREF_CHANNELS = ["email", "sms"] as const;
const prefOn = (prefs: CommPref[], topic: string, channel: string) => {
  const row = prefs.find((p) => p.topic === topic && p.channel === channel);
  return row ? row.subscribed : true;
};

function PreferencesCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal-prefs"], queryFn: api.preferences });
  const prefs = q.data ?? [];
  const set = useMutation({
    mutationFn: (v: { topic: string; channel: string; subscribed: boolean }) => api.setPreference(v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-prefs"] }),
  });
  return (
    <div className="card mt-5 p-5">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><Mail className="h-5 w-5" /> Communication preferences</h2>
      <p className="mt-1 text-xs text-slate-400">Choose what we send and how. Turning off “All communications” stops that channel entirely.</p>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-slate-400">
            <th className="pb-2 text-left font-medium">Topic</th>
            {PREF_CHANNELS.map((c) => <th key={c} className="pb-2 text-center font-medium capitalize">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {PREF_TOPICS.map((t) => (
            <tr key={t.key} className="border-t border-slate-100">
              <td className="py-2 text-slate-700">{t.label}</td>
              {PREF_CHANNELS.map((c) => (
                <td key={c} className="py-2 text-center">
                  <input type="checkbox" checked={prefOn(prefs, t.key, c)} disabled={set.isPending}
                    onChange={(e) => set.mutate({ topic: t.key, channel: c, subscribed: e.target.checked })} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FamilyCard() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["portal-family"], queryFn: api.family });
  const members = q.data ?? [];
  return (
    <div className="card mt-5 p-5">
      <div className="flex items-center justify-between">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><Users className="h-5 w-5" /> My family</h2>
        <button onClick={() => nav("/family")} className="text-xs font-medium accent-text hover:underline">Manage →</button>
      </div>
      <p className="mt-1 text-xs text-slate-400">Register family members for events from your account.</p>
      {members.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {members.map((m) => (
            <li key={m.contact_id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700">
              {m.display_name || `${m.first_name} ${m.last_name}`}
              <span className="text-xs text-slate-400">· {m.relationship}</span>
            </li>
          ))}
        </ul>
      ) : (
        <button onClick={() => nav("/family")} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:border-slate-400">
          + Add a family member
        </button>
      )}
    </div>
  );
}

const RECUR_STATUS: Record<string, string> = { active: "text-emerald-600", paused: "text-amber-600", cancelled: "text-slate-400", failed: "text-rose-600" };

function RecurringCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal-recurring"], queryFn: api.recurring });
  const cancel = useMutation({
    mutationFn: (id: string) => api.cancelRecurring(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-recurring"] }),
  });
  const plans = (q.data ?? []).filter((p) => p.status !== "cancelled");
  if (plans.length === 0) return null;
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  return (
    <div className="card mt-5 p-5">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900"><RefreshCw className="h-5 w-5" /> Recurring gifts</h2>
      <p className="mt-1 text-xs text-slate-400">Your ongoing support. You can cancel anytime.</p>
      <ul className="mt-3 space-y-2">
        {plans.map((p: RecurringPlan) => (
          <li key={p.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <div>
              <p className="font-semibold text-slate-900">{money(p.amount_cents)}<span className="text-xs font-normal text-slate-400">/{p.frequency}</span></p>
              <p className={`text-xs ${RECUR_STATUS[p.status] ?? "text-slate-400"}`}>{p.status}{p.next_run_at ? ` · next ${new Date(p.next_run_at).toLocaleDateString()}` : ""}</p>
            </div>
            {p.status === "active" && (
              <button onClick={() => { if (confirm("Cancel this recurring gift?")) cancel.mutate(p.id); }}
                disabled={cancel.isPending}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Cancel</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
