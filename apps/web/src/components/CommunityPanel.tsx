import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Award, X, Medal, Star } from "lucide-react";
import { api } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

// A tinted medal (or star, for the "special" tier) for a badge tier.
function TierIcon({ tier, className = "h-3.5 w-3.5" }: { tier: string; className?: string }) {
  const tint: Record<string, string> = { bronze: "#CD7F32", silver: "#9CA3AF", gold: "#D4A017" };
  if (tier === "special") return <Star className={className} color="#D4A017" />;
  return <Medal className={className} color={tint[tier] ?? "#CD7F32"} />;
}

// CommunityPanel manages a contact's earned badges and ad-hoc access grants.
export function CommunityPanel({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const earned = useQuery({ queryKey: ["contact-badges", contactId], queryFn: () => api.badges.forContact(contactId) });
  const catalog = useQuery({ queryKey: ["badges"], queryFn: api.badges.list });
  const grants = useQuery({ queryKey: ["access-grants", contactId], queryFn: () => api.accessGrants.list(contactId) });

  const [badgeId, setBadgeId] = useState("");
  const [ent, setEnt] = useState("");

  const inval = () => { qc.invalidateQueries({ queryKey: ["contact-badges", contactId] }); };
  const invalG = () => { qc.invalidateQueries({ queryKey: ["access-grants", contactId] }); };

  const award = useMutation({ mutationFn: () => api.badges.award(contactId, badgeId), onSuccess: () => { setBadgeId(""); inval(); toast.success("Badge awarded"); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Failed") });
  const revoke = useMutation({ mutationFn: (slug: string) => { const b = catalog.data?.find((x) => x.slug === slug); return api.badges.revoke(contactId, b!.id); }, onSuccess: inval });
  const grant = useMutation({ mutationFn: () => api.accessGrants.add(contactId, { entitlement: ent.trim() }), onSuccess: () => { setEnt(""); invalG(); toast.success("Access granted"); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Failed") });
  const ungrant = useMutation({ mutationFn: (gid: string) => api.accessGrants.remove(gid), onSuccess: invalG });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm flex items-center gap-2"><Award className="h-4 w-4" /> Community</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {/* Badges */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Badges</p>
          <div className="flex flex-wrap gap-1.5">
            {earned.data?.length ? earned.data.map((b) => (
              <span key={b.slug} className="group inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" title={b.description}>
                <TierIcon tier={b.tier} /> {b.name}
                <button onClick={() => revoke.mutate(b.slug)} className="text-muted-foreground opacity-0 group-hover:opacity-100"><X className="h-3 w-3" /></button>
              </span>
            )) : <span className="text-xs text-muted-foreground">No badges yet</span>}
          </div>
          <div className="mt-2 flex gap-2">
            <Select value={badgeId} onValueChange={setBadgeId}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Award a badge…" /></SelectTrigger>
              <SelectContent>
                {catalog.data?.map((b) => <SelectItem key={b.id} value={b.id}><span className="inline-flex items-center gap-1.5"><TierIcon tier={b.tier} /> {b.name}</span></SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" disabled={!badgeId || award.isPending} onClick={() => award.mutate()}>Award</Button>
          </div>
        </div>

        {/* Access grants */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Access grants</p>
          <div className="flex flex-wrap gap-1.5">
            {grants.data?.length ? grants.data.map((g) => (
              <span key={g.id} className="group inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                {g.entitlement}
                <button onClick={() => ungrant.mutate(g.id)} className="text-muted-foreground opacity-0 group-hover:opacity-100"><X className="h-3 w-3" /></button>
              </span>
            )) : <span className="text-xs text-muted-foreground">None</span>}
          </div>
          <div className="mt-2 flex gap-2">
            <Input value={ent} onChange={(e) => setEnt(e.target.value)} placeholder="e.g. board, youth-camp" className="h-8 text-xs" />
            <Button size="sm" variant="outline" disabled={!ent.trim() || grant.isPending} onClick={() => grant.mutate()}>Grant</Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
