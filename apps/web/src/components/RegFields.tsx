import type { FormField } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type Answers = Record<string, string | string[]>;
const asStr = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const asArr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
const isReq = (f: FormField) => !!f.props?.required || f.type === "waiver";

// Renders an event's custom registration fields and collects answers keyed by
// field id. Shared by the public page; the same field types the survey builder uses,
// plus number/date/waiver.
export function RegFields({ fields, answers, onChange }: { fields: FormField[]; answers: Answers; onChange: (a: Answers) => void }) {
  const set = (id: string, v: string | string[]) => onChange({ ...answers, [id]: v });
  return (
    <div className="space-y-4">
      {fields.map((f) => {
        const label = asStr(f.props?.label, "Question");
        const opts = asArr(f.props?.options);
        const val = answers[f.id];
        return (
          <div key={f.id}>
            {f.type !== "waiver" && <Label>{label}{isReq(f) && " *"}</Label>}
            {f.type === "short_text" && <Input value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "long_text" && <Textarea rows={3} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "number" && <Input type="number" value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "date" && <Input type="date" value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "dropdown" && (
              <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={asStr(val)} onChange={(e) => set(f.id, e.target.value)}>
                <option value="">Choose…</option>
                {opts.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            )}
            {f.type === "radio" && (
              <div className="mt-1 space-y-1.5">
                {opts.map((o) => <label key={o} className="flex items-center gap-2 text-sm"><input type="radio" name={f.id} checked={val === o} onChange={() => set(f.id, o)} /> {o}</label>)}
              </div>
            )}
            {f.type === "checkbox" && (
              <div className="mt-1 space-y-1.5">
                {opts.map((o) => { const arr = asArr(val); return (
                  <label key={o} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={arr.includes(o)} onChange={(e) => set(f.id, e.target.checked ? [...arr, o] : arr.filter((x) => x !== o))} /> {o}
                  </label>
                ); })}
              </div>
            )}
            {f.type === "waiver" && (
              <div className="rounded-md border bg-muted/30 p-3">
                <p className="mb-2 text-sm font-semibold">{label || "Liability waiver"}</p>
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded border bg-background p-2 text-xs text-muted-foreground">{asStr(f.props?.text, "")}</div>
                <label className="mt-2 flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={val === "accepted"} onChange={(e) => set(f.id, e.target.checked ? "accepted" : "")} /> I have read and agree *
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// missingRequired returns true if any required field (or waiver) is unanswered.
export function missingRequired(fields: FormField[], answers: Answers): boolean {
  return fields.some((f) => {
    if (!isReq(f)) return false;
    const v = answers[f.id];
    if (f.type === "waiver") return v !== "accepted";
    if (Array.isArray(v)) return v.length === 0;
    return !v;
  });
}
