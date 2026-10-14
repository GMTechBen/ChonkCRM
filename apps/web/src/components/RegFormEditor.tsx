import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { api, type EventItem, type FormField } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";

const TYPES = [
  { v: "short_text", l: "Short text" },
  { v: "long_text", l: "Paragraph" },
  { v: "number", l: "Number" },
  { v: "date", l: "Date" },
  { v: "dropdown", l: "Dropdown" },
  { v: "radio", l: "Single choice" },
  { v: "checkbox", l: "Multi choice" },
  { v: "waiver", l: "Waiver / consent" },
];
const hasOptions = (t: string) => ["dropdown", "radio", "checkbox"].includes(t);
const mkId = () => `f${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

// Builds an event's custom registration questions (saved to config.registration_fields).
export function RegFormEditor({ event }: { event: EventItem }) {
  const qc = useQueryClient();
  const [fields, setFields] = useState<FormField[]>(event.config?.registration_fields ?? []);
  const [dirty, setDirty] = useState(false);
  const update = (next: FormField[]) => { setFields(next); setDirty(true); };
  const setProp = (i: number, key: string, val: unknown) =>
    update(fields.map((f, j) => (j === i ? { ...f, props: { ...f.props, [key]: val } } : f)));

  const save = useMutation({
    mutationFn: () => api.events.setRegistrationForm(event.id, fields),
    onSuccess: () => { setDirty(false); qc.invalidateQueries({ queryKey: ["event", event.id] }); toast.success("Registration form saved"); },
  });

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Extra questions asked at signup — camp info, emergency contact, a liability waiver, etc.</p>
      {fields.map((f, i) => (
        <div key={f.id} className="space-y-2 rounded-lg border p-3">
          <div className="flex gap-2">
            <Select value={f.type} onValueChange={(v) => update(fields.map((x, j) => (j === i ? { ...x, type: v } : x)))}>
              <SelectTrigger className="w-[150px] shrink-0"><SelectValue /></SelectTrigger>
              <SelectContent>{TYPES.map((t) => <SelectItem key={t.v} value={t.v}>{t.l}</SelectItem>)}</SelectContent>
            </Select>
            <Input value={String(f.props?.label ?? "")} onChange={(e) => setProp(i, "label", e.target.value)} placeholder={f.type === "waiver" ? "Waiver title" : "Question / label"} />
            <Button variant="ghost" size="icon" className="shrink-0" onClick={() => update(fields.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
          {hasOptions(f.type) && (
            <Input value={Array.isArray(f.props?.options) ? (f.props!.options as string[]).join(", ") : ""}
              onChange={(e) => setProp(i, "options", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))}
              placeholder="Options, comma-separated" />
          )}
          {f.type === "waiver" && (
            <Textarea rows={4} value={String(f.props?.text ?? "")} onChange={(e) => setProp(i, "text", e.target.value)} placeholder="Waiver text the registrant must read & accept…" />
          )}
          {f.type !== "waiver" && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={!!f.props?.required} onChange={(e) => setProp(i, "required", e.target.checked)} /> Required
            </label>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => update([...fields, { id: mkId(), type: "short_text", props: { label: "" } }])}><Plus className="mr-1 h-3.5 w-3.5" /> Add field</Button>
        <Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>Save form</Button>
      </div>
    </div>
  );
}
