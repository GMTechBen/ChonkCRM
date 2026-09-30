import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { api, money } from "@/lib/api";

// Dedicated auction big-screen for projection: every lot with its live high bid,
// SSE-updated. Themed from the moment's display_config (accent + background), and
// shows a QR to the bidding page so guests can bid from their phones.
export function LiveAuctionBoard() {
  const { slug = "" } = useParams();
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ["board-auction", slug], queryFn: () => api.auction.publicItems(slug), refetchInterval: 4000, retry: false });
  const snap = useQuery({ queryKey: ["board-snap", slug], queryFn: () => api.live.snapshot(slug), refetchInterval: 15000, retry: false });

  useEffect(() => {
    if (!slug) return;
    const es = new EventSource(api.live.streamUrl(slug));
    es.onmessage = () => qc.invalidateQueries({ queryKey: ["board-auction", slug] });
    return () => es.close();
  }, [slug, qc]);

  const cfg = snap.data?.config ?? {};
  const accent = cfg.accent || "#34d399";
  const rootStyle: React.CSSProperties = {};
  if (cfg.font) rootStyle.fontFamily = cfg.font;
  if (cfg.bg_image) {
    rootStyle.backgroundImage = `linear-gradient(rgba(0,0,0,0.6), rgba(0,0,0,0.75)), url(${cfg.bg_image})`;
    rootStyle.backgroundSize = "cover"; rootStyle.backgroundPosition = "center"; rootStyle.backgroundAttachment = "fixed";
  } else if (cfg.bg_color) rootStyle.background = cfg.bg_color;
  const customBg = !!(cfg.bg_image || cfg.bg_color);

  const list = items.data ?? [];
  const giveUrl = typeof window !== "undefined" ? `${window.location.origin}/live/${slug}/auction` : "";

  return (
    <div className={`min-h-screen px-8 py-8 text-white ${customBg ? "" : "bg-gradient-to-b from-neutral-950 to-neutral-900"}`} style={rootStyle}>
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold tracking-tight">{cfg.headline || snap.data?.name || "Silent Auction"}</h1>
            <p className="mt-1 text-white/60">Bid from your phone — scan below</p>
          </div>
          {giveUrl && (
            <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-neutral-900">
              <QR value={giveUrl} />
              <span className="text-xs font-semibold">Scan to bid</span>
            </div>
          )}
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((it) => (
            <div key={it.id} className="flex flex-col overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/10">
              {it.image_url && <img src={it.image_url} alt={it.name} className="h-40 w-full object-cover" />}
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-lg font-semibold">{it.name}</span>
                  {it.status === "sold" ? <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs text-emerald-300">SOLD</span>
                    : it.category === "live" ? <span className="rounded bg-violet-500/20 px-2 py-0.5 text-xs text-violet-300">LIVE</span> : null}
                </div>
                <div className="mt-auto pt-4">
                  <div className="text-3xl font-bold tabular-nums" style={{ color: accent }}>
                    {it.current_bid_cents > 0 ? money(it.current_bid_cents) : money(it.starting_bid_cents)}
                  </div>
                  <div className="text-sm text-white/50">
                    {it.status === "sold" ? `Won by ${it.winner_name}` :
                     it.current_bid_cents > 0 ? `${it.bid_count} bids · high: ${it.high_bidder_name}` : "Opening bid"}
                  </div>
                </div>
              </div>
            </div>
          ))}
          {list.length === 0 && <p className="text-white/40">No auction items yet.</p>}
        </div>
      </div>
    </div>
  );
}

function QR({ value }: { value: string }) {
  return <QRCodeSVG value={value} size={120} />;
}
