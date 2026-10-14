import type { FormField } from "../lib/api";

export type Answers = Record<string, string | string[]>;
const asStr = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const asArr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
const isReq = (f: FormField) => !!f.props?.required || f.type === "waiver";
const inputCls = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

export function RegFields({ fields, answers, onChange }: { fields: FormField[]; answers: Answers; onChange: (a: Answers) => void }) {
  const set = (id: string, v: string | string[]) => onChange({ ...answers, [id]: v });
  return (
    <div className="space-y-3">
      {fields.map((f) => {
        const label = asStr(f.props?.label, "Question");
        const opts = asArr(f.props?.options);
        const val = answers[f.id];
        return (
          <div key={f.id}>
            {f.type !== "waiver" && <label className="mb-1 block text-sm font-medium text-slate-700">{label}{isReq(f) && " *"}</label>}
            {f.type === "short_text" && <input className={inputCls} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "long_text" && <textarea className={inputCls} rows={3} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "number" && <input type="number" className={inputCls} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "date" && <input type="date" className={inputCls} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)} />}
            {f.type === "dropdown" && (
              <select className={inputCls} value={asStr(val)} onChange={(e) => set(f.id, e.target.value)}>
                <option value="">Choose…</option>{opts.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            )}
            {f.type === "radio" && <div className="space-y-1">{opts.map((o) => <label key={o} className="flex items-center gap-2 text-sm"><input type="radio" name={f.id} checked={val === o} onChange={() => set(f.id, o)} /> {o}</label>)}</div>}
            {f.type === "checkbox" && <div className="space-y-1">{opts.map((o) => { const arr = asArr(val); return <label key={o} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={arr.includes(o)} onChange={(e) => set(f.id, e.target.checked ? [...arr, o] : arr.filter((x) => x !== o))} /> {o}</label>; })}</div>}
            {f.type === "waiver" && (
              <div className="rounded-md border bg-slate-50 p-3">
                <p className="mb-1 text-sm font-semibold">{label || "Liability waiver"}</p>
                <div className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded border bg-white p-2 text-xs text-slate-500">{asStr(f.props?.text)}</div>
                <label className="mt-2 flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={val === "accepted"} onChange={(e) => set(f.id, e.target.checked ? "accepted" : "")} /> I have read and agree *</label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function missingRequired(fields: FormField[], answers: Answers): boolean {
  return fields.some((f) => {
    if (!isReq(f)) return false;
    const v = answers[f.id];
    if (f.type === "waiver") return v !== "accepted";
    if (Array.isArray(v)) return v.length === 0;
    return !v;
  });
}
