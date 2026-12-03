import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { api, money, type LiveSnapshot } from "@/lib/api";
import { fireConfetti } from "@/lib/confetti";
import { Flame } from "lucide-react";

// Big-screen gala display ("raise the paddle"). Public, full-bleed, dark. Subscribes
// to the live SSE stream for instant updates as gifts/pledges are recorded, with a
// polling backstop so a dropped connection self-heals on flaky venue wifi.
function useLiveSnapshot(slug: string) {
  const [snap, setSnap] = useState<LiveSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!slug) return;
    let closed = false;
    // Instant path: Server-Sent Events.
    const es = new EventSource(api.live.streamUrl(slug));
    es.onmessage = (e) => {
      try {
        setSnap(JSON.parse(e.data));
        setConnected(true);
      } catch { /* ignore malformed frame */ }
    };
    es.onerror = () => setConnected(false); // EventSource auto-reconnects
    // Backstop: poll every 12s in case SSE is blocked by a proxy.
    const poll = setInterval(() => {
      api.live.snapshot(slug).then((s) => { if (!closed) setSnap(s); }).catch(() => {});
    }, 12000);
    // Seed immediately so the screen isn't blank before the first SSE frame.
    api.live.snapshot(slug).then((s) => { if (!closed) setSnap(s); }).catch(() => {});
    return () => { closed = true; es.close(); clearInterval(poll); };
  }, [slug]);
  return { snap, connected };
}

function Thermometer({ total, goal, base, matched, accent }: { total: number; goal: number; base: number; matched: number; accent?: string }) {
  const pct = goal > 0 ? Math.min(100, (total / goal) * 100) : 0;
  const barStyle: React.CSSProperties = accent
    ? { width: `${pct}%`, background: accent }
    : { width: `${pct}%` };
  return (
    <div>
      <div className="flex items-end justify-between">
        <div className="text-7xl font-bold tabular-nums tracking-tight text-white sm:text-8xl">{money(total)}</div>
        <div className="pb-2 text-2xl font-medium text-emerald-300/80">of {money(goal)} goal</div>
      </div>
      {matched > 0 && (
        <p className="mt-1 text-lg text-amber-300/90">{money(base)} raised + {money(matched)} matched</p>
      )}
      <div className="mt-4 h-8 w-full overflow-hidden rounded-full bg-white/10 ring-1 ring-white/10">
        <div
          className={`h-full rounded-full transition-[width] duration-1000 ease-out ${accent ? "" : "bg-gradient-to-r from-emerald-500 to-emerald-300"}`}
          style={barStyle}
        />
      </div>
      <div className="mt-2 text-right text-xl font-semibold" style={accent ? { color: accent } : { color: "rgb(110 231 183)" }}>{Math.round(pct)}%</div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
      <div className="text-sm font-medium uppercase tracking-widest text-white/50">{label}</div>
      <div className="mt-1 text-4xl font-bold tabular-nums text-white">{value}</div>
    </div>
  );
}

export function LiveGalaDisplay() {
  const { slug = "" } = useParams();
  const { snap, connected } = useLiveSnapshot(slug);
  // Flash the total when it grows (a gift just landed).
  const prevTotal = useRef(0);
  const milestone = useRef(0); // highest 25%-milestone celebrated so far
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!snap) return;
    const total = snap.total_with_match_cents;
    if (total > prevTotal.current && prevTotal.current > 0) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 1200);
      // Fire confetti when we cross a new 25% goal milestone.
      const pct = snap.goal_cents > 0 ? (total / snap.goal_cents) * 100 : 0;
      const reached = Math.floor(pct / 25) * 25;
      if (reached > milestone.current && reached >= 25) {
        milestone.current = reached;
        fireConfetti();
      }
      prevTotal.current = total;
      return () => clearTimeout(t);
    }
    prevTotal.current = total;
    if (milestone.current === 0 && snap.goal_cents > 0) {
      milestone.current = Math.floor((total / snap.goal_cents) * 100 / 25) * 25; // seed without celebrating initial state
    }
  }, [snap?.total_with_match_cents]);

  const giveUrl = typeof window !== "undefined" ? `${window.location.origin}/live/${slug}/give` : "";

  if (!snap) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-950 text-white/60">
        <p className="text-xl">Connecting to the live display…</p>
      </div>
    );
  }

  const matched = snap.match_multiplier > 1 && snap.match_pool_cents > 0;
  const cfg = snap.config ?? {};
  const accent = cfg.accent || "";

  // Editable theme: background (image or color), font, text color.
  const rootStyle: React.CSSProperties = {};
  if (cfg.font) rootStyle.fontFamily = cfg.font;
  if (cfg.text_color) rootStyle.color = cfg.text_color;
  if (cfg.bg_image) {
    rootStyle.backgroundImage = `linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0.72)), url(${cfg.bg_image})`;
    rootStyle.backgroundSize = "cover";
    rootStyle.backgroundPosition = "center";
    rootStyle.backgroundAttachment = "fixed";
  } else if (cfg.bg_color) {
    rootStyle.background = cfg.bg_color;
  }
  const customBg = !!(cfg.bg_image || cfg.bg_color);

  return (
    <div className={`min-h-screen px-8 py-8 text-white ${customBg ? "" : "bg-gradient-to-b from-neutral-950 to-neutral-900"}`} style={rootStyle}>
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{cfg.headline || snap.name}</h1>
            <p className="text-white/50">{cfg.subhead || "Chonk Cat Collective"}</p>
          </div>
          <span className={`flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ${connected ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-white/50"}`}>
            <span className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-400" : "bg-white/40"}`} /> {connected ? "Live" : "Reconnecting"}
          </span>
        </div>

        {/* Match banner */}
        {matched && (
          <div className="mt-6 rounded-2xl bg-gradient-to-r from-amber-500/20 to-orange-500/20 p-4 text-center ring-1 ring-amber-400/30">
            <span className="inline-flex items-center gap-2 text-2xl font-bold text-amber-300"><Flame className="h-6 w-6" /> Every gift {snap.match_multiplier}× matched</span>
            <span className="ml-3 text-amber-200/80">— {money(snap.match_pool_cents)} match pool</span>
          </div>
        )}

        {/* Thermometer + scan-to-give */}
        <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_auto]">
          <div className={`rounded-3xl bg-white/5 p-8 ring-1 transition-shadow duration-500 ${flash ? "ring-emerald-400/60 shadow-[0_0_60px_-10px] shadow-emerald-500/50" : "ring-white/10"}`}>
            <Thermometer total={snap.total_with_match_cents} goal={snap.goal_cents} base={snap.raised_cents} matched={snap.matched_cents} accent={accent} />
          </div>
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-white p-6 text-neutral-900 ring-1 ring-white/10">
            <QRCodeSVG value={giveUrl} size={148} />
            <p className="text-sm font-semibold">Scan to give</p>
          </div>
        </div>

        {/* Stats */}
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Raised" value={money(snap.raised_cents)} />
          <Stat label="Gifts" value={String(snap.gift_count)} />
          <Stat label="Donors" value={String(snap.donor_count)} />
          <Stat label="Committed" value={money(snap.committed_cents)} />
        </div>

        {/* Fund-a-need levels */}
        {snap.levels.length > 0 && (
          <div className="mt-8">
            <h2 className="mb-3 text-xl font-semibold text-white/80">Fund a need</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {snap.levels.map((l) => {
                const pct = l.goal_qty > 0 ? Math.min(100, (l.claimed / l.goal_qty) * 100) : (l.claimed > 0 ? 100 : 0);
                return (
                  <div key={l.id} className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                    <div className="flex items-baseline justify-between">
                      <span className="text-lg font-semibold">{money(l.amount_cents)}</span>
                      <span className="text-sm text-white/50">{l.goal_qty > 0 ? `${l.claimed} / ${l.goal_qty}` : `${l.claimed} given`}</span>
                    </div>
                    <p className="text-sm text-white/60">{l.label}</p>
                    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-700" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Recent gifts + leaderboards */}
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <h2 className="mb-3 text-xl font-semibold text-white/80">Recent gifts</h2>
            <div className="space-y-2">
              {snap.recent.length === 0 && <p className="text-white/40">Be the first to give tonight.</p>}
              {snap.recent.map((g, i) => (
                <div key={`${g.name}-${g.at}-${i}`}
                  className={`flex items-center justify-between rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10 ${i === 0 ? "animate-pulse-once" : ""}`}>
                  <span className="font-medium">{g.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-lg font-bold tabular-nums text-emerald-300">{money(g.amount_cents)}</span>
                    {g.kind === "pledge" && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-xs text-amber-300">pledge</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-8">
            <div>
              <h2 className="mb-3 text-xl font-semibold text-white/80">Top supporters</h2>
              <div className="space-y-2">
                {snap.leaders.map((l, i) => (
                  <div key={`${l.name}-${i}`} className="flex items-center justify-between rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
                    <span className="flex items-center gap-3">
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${i === 0 ? "bg-amber-400 text-neutral-900" : "bg-white/10 text-white/70"}`}>{i + 1}</span>
                      <span className="font-medium">{l.name}</span>
                    </span>
                    <span className="text-lg font-bold tabular-nums text-white">{money(l.amount_cents)}</span>
                  </div>
                ))}
              </div>
            </div>
            {snap.chapter_leaders.length > 0 && (
              <div>
                <h2 className="mb-3 text-xl font-semibold text-white/80">Top chapters</h2>
                <div className="space-y-2">
                  {snap.chapter_leaders.map((l, i) => (
                    <div key={`${l.name}-${i}`} className="flex items-center justify-between rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
                      <span className="flex items-center gap-3">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${i === 0 ? "bg-emerald-400 text-neutral-900" : "bg-white/10 text-white/70"}`}>{i + 1}</span>
                        <span className="font-medium">{l.name}</span>
                      </span>
                      <span className="text-lg font-bold tabular-nums text-white">{money(l.amount_cents)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
