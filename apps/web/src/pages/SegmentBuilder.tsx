import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Users, Zap } from "lucide-react";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { ConditionBuilder } from "@/components/ConditionBuilder";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

export function SegmentBuilder() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [filter, setFilter] = useState<Record<string, unknown>>({});

  const preview = useQuery({ queryKey: ["segment-preview", filter], queryFn: () => api.lists.previewSegment(filter) });

  const save = useMutation({
    mutationFn: () => api.lists.create({ name, kind: "smart", filter }),
    onSuccess: () => { toast.success("Segment saved"); navigate("/lists"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const saveAndAutomate = useMutation({
    mutationFn: () => api.lists.create({ name, kind: "smart", filter }),
    onSuccess: (l) => navigate(`/automations?segment=${l.id}&name=${encodeURIComponent(name)}`),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  return (
    <Layout>
      <PageHeader title="Segment builder" description="Build a smart segment (incl. fundraising levels & time windows); it re-evaluates live as contacts give and change." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Conditions (all must match)</CardTitle></CardHeader>
          <CardContent>
            <ConditionBuilder value={filter} onChange={setFilter} />
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader><CardTitle>Matching contacts</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-primary"><Users className="h-6 w-6" /></div>
              <div>
                <p className="text-3xl font-semibold">{preview.isFetching ? "…" : preview.data?.count ?? 0}</p>
                <p className="text-xs text-muted-foreground">contacts match</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Segment name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="$1,000+ this year" />
            </div>
            <Button className="w-full" disabled={!name || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save as smart segment"}
            </Button>
            <Button variant="outline" className="w-full" disabled={!name || saveAndAutomate.isPending} onClick={() => saveAndAutomate.mutate()}>
              <Zap className="h-4 w-4" /> Save & create automation
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
