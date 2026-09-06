import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { MapPin, Users, IdCard, DollarSign, HandHeart } from "lucide-react";
import { api, money, type ChapterStat } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { DataTable } from "@/components/DataTable";
import { BarMini } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ChapterComparison } from "@/components/ChapterComparison";

export function Chapters() {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["chapter-stats"], queryFn: api.reports.chapters });
  const rows = q.data ?? [];

  const totals = rows.reduce(
    (a, c) => ({ members: a.members + c.members, revenue: a.revenue + c.revenue_cents, hours: a.hours + c.volunteer_hours, contacts: a.contacts + c.contacts }),
    { members: 0, revenue: 0, hours: 0, contacts: 0 },
  );
  const top = [...rows].sort((a, b) => b.revenue_cents - a.revenue_cents)[0];
  const byContacts = [...rows].sort((a, b) => b.contacts - a.contacts).map((c) => ({ name: c.name, contacts: c.contacts }));

  // Group chapters by region for the regional breakdown.
  const regions = useMemo(() => {
    const m = new Map<string, ChapterStat[]>();
    for (const c of rows) {
      const key = c.region || "Unassigned";
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(c);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const cols = useMemo<ColumnDef<ChapterStat, unknown>[]>(() => [
    { accessorKey: "name", header: "Chapter", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "region", header: "Region", cell: ({ row }) => <span className="capitalize text-muted-foreground">{row.original.region || "—"}</span> },
    { accessorKey: "contacts", header: "Contacts", cell: ({ row }) => row.original.contacts },
    { accessorKey: "members", header: "Members", cell: ({ row }) => row.original.members },
    { accessorKey: "donors", header: "Donors", cell: ({ row }) => row.original.donors },
    { accessorKey: "revenue_cents", header: "Revenue", cell: ({ row }) => <span className="font-medium">{money(row.original.revenue_cents)}</span> },
    { accessorKey: "volunteer_hours", header: "Volunteer hrs", cell: ({ row }) => Math.round(row.original.volunteer_hours) },
  ], []);

  return (
    <Layout>
      <PageHeader title="Chapters" description="Membership, giving, and volunteering by chapter & region" />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Active chapters" value={String(rows.length)} icon={MapPin} />
        <KpiTile label="Total members" value={String(totals.members)} sub={`${totals.contacts} contacts`} icon={IdCard} accent="text-emerald-600" />
        <KpiTile label="Revenue (all chapters)" value={money(totals.revenue)} sub={top ? `Top: ${top.name}` : undefined} icon={DollarSign} accent="text-blue-600" />
        <KpiTile label="Volunteer hours" value={String(Math.round(totals.hours))} icon={HandHeart} accent="text-amber-600" />
      </div>

      <Tabs defaultValue="comparison">
        <TabsList>
          <TabsTrigger value="comparison">Comparison</TabsTrigger>
          <TabsTrigger value="overview">Overview</TabsTrigger>
        </TabsList>

        <TabsContent value="comparison">
          <ChapterComparison rows={rows} />
        </TabsContent>

        <TabsContent value="overview">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-4 w-4" /> Contacts by chapter</CardTitle><CardDescription>Where our community is concentrated</CardDescription></CardHeader>
              <CardContent>
                {byContacts.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">No data.</p>
                  : <BarMini data={byContacts} xKey="name" yKey="contacts" horizontal height={Math.max(160, byContacts.length * 26)} />}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="h-4 w-4" /> By region</CardTitle><CardDescription>Chapters grouped by geographic region</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                {regions.map(([region, chs]) => {
                  const rev = chs.reduce((n, c) => n + c.revenue_cents, 0);
                  const members = chs.reduce((n, c) => n + c.members, 0);
                  return (
                    <div key={region} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium capitalize">{region}</span>
                        <span className="text-sm text-muted-foreground">{money(rev)} · {members} members</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {chs.map((c) => <span key={c.chapter_id} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{c.name}</span>)}
                      </div>
                    </div>
                  );
                })}
                {regions.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No chapters.</p>}
              </CardContent>
            </Card>
          </div>

          <div className="mt-4">
            <DataTable columns={cols} tableKey="chapters" data={rows} loading={q.isLoading} searchPlaceholder="Search chapters…" onRowClick={(c) => navigate(`/chapters/${c.chapter_id}`)} />
          </div>
        </TabsContent>
      </Tabs>
    </Layout>
  );
}
