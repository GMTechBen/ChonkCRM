import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { api } from "../lib/api";
import { accentVars } from "../lib/theme";
import { ShareRow } from "./Account";
import { PawPrint, MapPin, Medal, Star } from "lucide-react";

// A tinted medal (or star, for the "special" tier) for a badge tier.
function TierIcon({ tier, className = "h-4 w-4" }: { tier: string; className?: string }) {
  const tint: Record<string, string> = { bronze: "#CD7F32", silver: "#9CA3AF", gold: "#D4A017" };
  if (tier === "special") return <Star className={className} color="#D4A017" />;
  return <Medal className={className} color={tint[tier] ?? "#CD7F32"} />;
}

// Public, unauthenticated, socials-ready view of a member's achievements. Shows
// only what the member opted to share — never contact details or giving.
export function PublicProfile() {
  const { slug = "" } = useParams();
  const q = useQuery({ queryKey: ["public-profile", slug], queryFn: () => api.publicProfile(slug), retry: false });

  if (q.isLoading) return <Centered>Loading…</Centered>;
  if (q.isError || !q.data) return <Centered>This profile is private or doesn’t exist.</Centered>;
  const p = q.data;

  return (
    <div className="min-h-screen" style={accentVars(p.accent)}>
      <div className="mx-auto max-w-xl px-4 py-8 sm:py-14">
        <div className="card overflow-hidden">
          {/* Hero banner */}
          <div className="accent-grad px-6 py-10 text-center text-white">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-white/20 text-4xl backdrop-blur">🐈</div>
            <h1 className="mt-4 text-2xl font-bold">{p.display_name}</h1>
            {p.bio && <p className="mx-auto mt-1 max-w-sm text-sm text-white/80">{p.bio}</p>}
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/20 px-4 py-1.5 text-sm font-semibold backdrop-blur">
              <span className="inline-flex items-center gap-1.5"><PawPrint className="h-4 w-4" /> {p.level}</span><span className="text-white/70">·</span><span>{p.points} pts</span>
            </div>
          </div>

          {/* Quick facts */}
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 text-center">
            <Fact label="Level" value={p.level} />
            {p.volunteer_hours != null ? <Fact label="Volunteer hrs" value={String(p.volunteer_hours)} /> : <Fact label="Points" value={String(p.points)} />}
            <Fact label="Member since" value={p.member_since ? String(p.member_since) : "—"} />
          </div>

          <div className="space-y-5 p-6">
            {p.chapter && (
              <p className="inline-flex w-full items-center justify-center gap-1.5 text-center text-sm text-slate-500"><MapPin className="h-4 w-4" /> {p.chapter} Chapter</p>
            )}

            {p.badges.length > 0 && (
              <div>
                <h2 className="mb-3 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">Badges Earned</h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {p.badges.map((b) => (
                    <div key={b.slug} className="flex flex-col items-center gap-1 rounded-2xl border border-slate-200 bg-white/60 p-4 text-center">
                      <TierIcon tier={b.tier} className="h-6 w-6" />
                      <span className="text-xs font-medium text-slate-700">{b.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-center pt-1">
              <ShareRow url={`${location.origin}/u/${slug}`} />
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">🐈 Chonk Cat Collective</p>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 py-4">
      <p className="text-lg font-bold accent-text">{value}</p>
      <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
    </div>
  );
}
function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#F9F6EC] p-6 text-sm text-slate-500">{children}</div>;
}
