import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Users, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { KpiTile } from "@/components/KpiTile";
import { AreaMini, BarMini } from "@/components/charts";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent>{children}</CardContent></Card>;
}

export function Volunteers() {
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["volunteer-stats"], queryFn: api.reports.volunteerStats });
  const opps = useQuery({ queryKey: ["opportunities"], queryFn: () => api.volunteer.opportunities() });
  const skills = useQuery({ queryKey: ["skillCat"], queryFn: api.volunteer.skills });
  const certs = useQuery({ queryKey: ["certCat"], queryFn: api.volunteer.certs });

  const [title, setTitle] = useState("");
  const [type, setType] = useState("event");
  const createOpp = useMutation({ mutationFn: () => api.volunteer.createOpportunity({ title, type }), onSuccess: () => { setTitle(""); qc.invalidateQueries({ queryKey: ["opportunities"] }); toast.success("Opportunity created"); } });
  const [skillName, setSkillName] = useState("");
  const createSkill = useMutation({ mutationFn: () => api.volunteer.createSkill(skillName), onSuccess: () => { setSkillName(""); qc.invalidateQueries({ queryKey: ["skillCat"] }); } });
  const [certName, setCertName] = useState("");
  const [certMonths, setCertMonths] = useState("24");
  const createCert = useMutation({ mutationFn: () => api.volunteer.createCert(certName, parseInt(certMonths || "0", 10)), onSuccess: () => { setCertName(""); qc.invalidateQueries({ queryKey: ["certCat"] }); } });

  return (
    <Layout>
      <PageHeader title="Volunteers" description="Skills, certifications & logged hours" />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        <KpiTile label="Total hours" value={stats.data ? Math.round(stats.data.total_hours).toLocaleString() : "…"} icon={Clock} />
        <KpiTile label="Active volunteers" value={stats.data ? String(stats.data.active_volunteers) : "…"} icon={Users} accent="text-blue-600" />
        <Card className="lg:col-span-2">
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">Hours logged (12 mo)</CardTitle></CardHeader>
          <CardContent className="p-2"><AreaMini height={110} xKey="month" yKey="hours"
            data={(stats.data?.hours_by_month ?? []).map((m) => ({ month: m.month.slice(5), hours: m.hours }))} /></CardContent>
        </Card>
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {stats.data && stats.data.top_skills.length > 0 && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Top skills</CardTitle><CardDescription>Volunteers per skill</CardDescription></CardHeader>
            <CardContent><BarMini height={180} horizontal xKey="name" yKey="count" colorOffset={1}
              data={stats.data.top_skills.map((s) => ({ name: s.name, count: s.count }))} /></CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-1.5 text-sm"><Trophy className="h-4 w-4 text-amber-500" /> Top volunteers</CardTitle><CardDescription>By logged hours</CardDescription></CardHeader>
          <CardContent>
            {(stats.data?.top_volunteers?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No logged hours yet.</p>
            ) : (
              <ol className="space-y-2">
                {stats.data!.top_volunteers!.map((v, i) => (
                  <li key={v.contact_id} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">{i + 1}</span>
                      <Link to={`/contacts/${v.contact_id}`} className="font-medium hover:underline">{v.name}</Link>
                    </span>
                    <span className="text-muted-foreground">{Math.round(v.hours)} hrs</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel title="Opportunities">
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <div className="flex-1"><Label className="mb-1 block">Title</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Spring Cuddle Day" /></div>
              <div><Label className="mb-1 block">Type</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>{["adoption", "clinic", "social", "event", "other"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t.replace("_", " ")}</SelectItem>)}</SelectContent>
                </Select></div>
              <Button disabled={!title || createOpp.isPending} onClick={() => createOpp.mutate()}>Create</Button>
            </div>
            <ul className="divide-y text-sm">
              {opps.data?.map((o) => (
                <li key={o.id}>
                  <Link to={`/opportunities/${o.id}`} className="flex items-center justify-between py-2 hover:text-primary">
                    <span className="font-medium">{o.title}</span>
                    <Badge variant="muted">{o.type}{o.needed_count > 0 ? ` · needs ${o.needed_count}` : ""}</Badge>
                  </Link>
                </li>
              ))}
              {opps.data && opps.data.length === 0 && <li className="py-4 text-center text-muted-foreground">No opportunities yet</li>}
            </ul>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Skills catalog">
            <div className="mb-2 flex gap-1">
              <Input className="h-8" value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="Lap Warming" />
              <Button size="sm" disabled={!skillName} onClick={() => createSkill.mutate()}>Add</Button>
            </div>
            <div className="flex flex-wrap gap-1">{skills.data?.map((s) => <Badge key={s.id} variant="secondary">{s.name}</Badge>)}</div>
          </Panel>
          <Panel title="Certifications catalog">
            <div className="mb-2 flex gap-1">
              <Input className="h-8" value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="Chainsaw Cert" />
              <Input className="h-8 w-14" value={certMonths} onChange={(e) => setCertMonths(e.target.value)} placeholder="mo" />
              <Button size="sm" disabled={!certName} onClick={() => createCert.mutate()}>Add</Button>
            </div>
            <div className="flex flex-wrap gap-1">{certs.data?.map((c) => <Badge key={c.id} variant="warning">{c.name}</Badge>)}</div>
          </Panel>
        </div>
      </div>
    </Layout>
  );
}
