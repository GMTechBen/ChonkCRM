import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function Lists() {
  const lists = useQuery({ queryKey: ["lists"], queryFn: api.lists.all });
  const [selected, setSelected] = useState<string | null>(null);
  const members = useQuery({ queryKey: ["members", selected], queryFn: () => api.lists.members(selected!), enabled: !!selected });

  return (
    <Layout>
      <PageHeader title="Lists & Segments" description="Static lists and smart segments"
        actions={<Button asChild><Link to="/segments">New segment</Link></Button>} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent"><TableHead>Name</TableHead><TableHead>Kind</TableHead><TableHead className="text-right">Members</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {lists.data?.map((l) => (
                <TableRow key={l.id} onClick={() => setSelected(l.id)}
                  className={cn("cursor-pointer", selected === l.id && "bg-muted")}>
                  <TableCell className="font-medium">{l.name}</TableCell>
                  <TableCell><Badge variant={l.kind === "smart" ? "default" : "muted"}>{l.kind}</Badge></TableCell>
                  <TableCell className="text-right text-muted-foreground">{l.count}</TableCell>
                </TableRow>
              ))}
              {lists.data && lists.data.length === 0 && (
                <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">No lists yet</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">{selected ? "Members" : "Select a list to preview members"}</CardTitle></CardHeader>
          <CardContent>
            {selected && (
              members.isLoading ? <p className="text-muted-foreground">Loading…</p> :
              members.data?.length ? (
                <ul className="space-y-1 text-sm">
                  {members.data.map((m) => (
                    <li key={m.id}><Link to={`/contacts/${m.id}`} className="text-primary hover:underline">{m.display_name}</Link></li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No members</p>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
