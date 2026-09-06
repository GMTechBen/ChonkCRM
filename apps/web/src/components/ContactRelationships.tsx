import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";

// ContactRelationships renders a contact's relationships with add + remove. The
// current contact is party A, so a type's A→B label describes this contact's role.
export function ContactRelationships({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const rels = useQuery({ queryKey: ["rels", contactId], queryFn: () => api.contacts.relationships(contactId) });
  const [adding, setAdding] = useState(false);
  const inv = () => qc.invalidateQueries({ queryKey: ["rels", contactId] });
  const remove = useMutation({
    mutationFn: (relId: string) => api.contacts.deleteRelationship(relId),
    onSuccess: () => { inv(); toast.success("Relationship removed"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-sm">Relationships</CardTitle>
        <Button size="sm" variant="ghost" onClick={() => setAdding(true)}><Plus className="mr-1 h-3.5 w-3.5" /> Add</Button>
      </CardHeader>
      <CardContent>
        {rels.data?.length ? (
          <ul className="space-y-1.5 text-sm">
            {rels.data.map((r) => (
              <li key={r.id} className="group flex items-center gap-2">
                <span className="text-muted-foreground">{r.role}</span>
                <Link to={`/contacts/${r.other_contact_id}`} className="flex-1 text-primary hover:underline">{r.other_name}</Link>
                <button onClick={() => remove.mutate(r.id)} className="opacity-0 transition group-hover:opacity-100" title="Remove">
                  <X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">None</p>}
      </CardContent>
      {adding && <AddRelationshipDialog contactId={contactId} onClose={() => setAdding(false)} onSaved={inv} />}
    </Card>
  );
}

function AddRelationshipDialog({ contactId, onClose, onSaved }: { contactId: string; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState("");
  const [other, setOther] = useState<{ id: string; name: string } | null>(null);
  const [typeId, setTypeId] = useState("");
  const [description, setDescription] = useState("");
  const types = useQuery({ queryKey: ["rel-types"], queryFn: api.relationshipTypes.list });
  const results = useQuery({
    queryKey: ["contact-search", q],
    queryFn: () => api.contacts.search(q, 8),
    enabled: q.trim().length >= 2 && !other,
  });
  const save = useMutation({
    mutationFn: () => api.contacts.addRelationship(contactId, { other_contact_id: other!.id, type_id: typeId, description: description || undefined }),
    onSuccess: () => { onSaved(); onClose(); toast.success("Relationship added"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add relationship</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Related contact</Label>
            {other ? (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>{other.name}</span>
                <button onClick={() => setOther(null)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <div className="relative">
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts…" autoFocus />
                {q.trim().length >= 2 && (results.data?.contacts?.length ?? 0) > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-md border bg-popover shadow-md">
                    {results.data!.contacts.filter((c) => c.id !== contactId).map((c) => (
                      <li key={c.id}>
                        <button onClick={() => { setOther({ id: c.id, name: c.display_name }); setQ(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent">{c.display_name}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Relationship type</Label>
            <Select value={typeId} onValueChange={setTypeId}><SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
              <SelectContent>{(types.data ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name_a_b} <span className="text-muted-foreground">/ {t.name_b_a}</span></SelectItem>)}</SelectContent></Select>
            <p className="text-xs text-muted-foreground">This contact is the “{types.data?.find((t) => t.id === typeId)?.name_a_b ?? "…"}”.</p>
          </div>
          <div className="space-y-1.5"><Label>Note (optional)</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. emergency contact" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!other || !typeId || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
