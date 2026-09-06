import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Users, IdCard, DollarSign, HandHeart, Repeat } from "lucide-react";
import { api, money } from "@/lib/api";
import { DetailShell } from "@/components/DetailShell";
import { KpiTile } from "@/components/KpiTile";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

function List({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent>{empty ? <p className="text-sm text-muted-foreground">None</p> : <ul className="space-y-2 text-sm">{children}</ul>}</CardContent>
    </Card>
  );
}

export function ChapterDetail() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["chapter-detail", id], queryFn: () => api.reports.chapterDetail(id) });
  const d = q.data;
  const s = d?.stat;
  const avgGift = s && s.gifts > 0 ? Math.round(s.revenue_cents / s.gifts) : 0;

  return (
    <DetailShell backTo="/chapters" backLabel="Chapters" loading={q.isLoading}
      title={s?.name ?? "Chapter"} subtitle={s?.region ? <span className="capitalize">{s.region} region</span> : undefined}>
      {d && s && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiTile label="Contacts" value={s.contacts.toLocaleString()} icon={Users} />
            <KpiTile label="Members" value={s.members.toLocaleString()} icon={IdCard} accent="text-blue-600" />
            <KpiTile label="Revenue" value={money(s.revenue_cents)} sub={`${s.gifts} gifts · ${money(avgGift)} avg`} icon={DollarSign} accent="text-emerald-600" />
            <KpiTile label="Volunteer hrs" value={Math.round(s.volunteer_hours).toLocaleString()} sub={`${s.active_volunteers} active`} icon={HandHeart} accent="text-violet-600" />
            <KpiTile label="Sustainers" value={s.sustainers.toLocaleString()} sub={`${s.new_members} new members`} icon={Repeat} accent="text-amber-600" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <List title="Recent gifts" empty={d.recent_gifts.length === 0}>
              {d.recent_gifts.map((g) => (
                <li key={g.order_id} className="flex items-center justify-between">
                  <Link to={`/contacts/${g.contact_id}`} className="text-primary hover:underline">{g.contact_name}</Link>
                  <span className="flex items-center gap-3 text-muted-foreground">
                    <span className="font-medium text-foreground tabular-nums">{money(g.amount_cents)}</span>
                    <span className="text-xs">{new Date(g.created_at).toLocaleDateString()}</span>
                  </span>
                </li>
              ))}
            </List>

            <List title="Upcoming events" empty={d.upcoming_events.length === 0}>
              {d.upcoming_events.map((e) => (
                <li key={e.id} className="flex items-center justify-between">
                  <Link to={`/events/${e.id}`} className="text-primary hover:underline">{e.title}</Link>
                  <span className="text-xs text-muted-foreground">{e.start_at ? new Date(e.start_at).toLocaleDateString() : "TBD"}</span>
                </li>
              ))}
            </List>

            <List title="Top volunteers" empty={d.top_volunteers.length === 0}>
              {d.top_volunteers.map((v) => (
                <li key={v.id} className="flex items-center justify-between">
                  <Link to={`/contacts/${v.id}`} className="text-primary hover:underline">{v.name}</Link>
                  <span className="text-muted-foreground">{v.extra} hrs</span>
                </li>
              ))}
            </List>

            <List title="Recent members" empty={d.new_member_list.length === 0}>
              {d.new_member_list.map((m) => (
                <li key={m.id} className="flex items-center justify-between">
                  <Link to={`/contacts/${m.id}`} className="text-primary hover:underline">{m.name}</Link>
                  <span className="text-xs text-muted-foreground">{m.extra}</span>
                </li>
              ))}
            </List>
          </div>
        </div>
      )}
    </DetailShell>
  );
}
