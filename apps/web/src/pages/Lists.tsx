import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Pencil } from "lucide-react";
import { api, type List } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

export function Lists() {
  const lists = useQuery({ queryKey: ["lists"], queryFn: api.lists.all });
  const [selected, setSelected] = useState<string | null>(null);
  const [edit, setEdit] = useState<List | null>(null);
  const members = useQuery({ queryKey: ["members", selected], queryFn: () => api.lists.members(selected!), enabled: !!selected });
  const selectedList = lists.data?.find((l) => l.id === selected);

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
                  <TableCell><Badge variant={l.kind === "smart" ? "info" : "muted"} dot className="capitalize">{l.kind}</Badge></TableCell>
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
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-sm">{selectedList ? selectedList.name : selected ? "Members" : "Select a list to preview members"}</CardTitle>
            {selectedList && (
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEdit(selectedList)}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>
                {selectedList.kind === "smart" && <Button size="sm" variant="ghost" asChild><Link to={`/segments?id=${selectedList.id}`}>Edit filter</Link></Button>}
              </div>
            )}
          </CardHeader>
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

      {edit && <ListEditDialog list={edit} onClose={() => setEdit(null)} />}
    </Layout>
  );
}

function ListEditDialog({ list, onClose }: { list: List; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState((list as List & { description?: string }).description ?? "");
  const save = useMutation({
    mutationFn: () => api.lists.update(list.id, { name, description, filter: list.filter }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["lists"] }); onClose(); toast.success("List updated"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit list</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this list is for" /></div>
          {list.kind === "smart" && <p className="text-xs text-muted-foreground">This is a smart segment — edit its filter rules in the segment builder.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!name || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
