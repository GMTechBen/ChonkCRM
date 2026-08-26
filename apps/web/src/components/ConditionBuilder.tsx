import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Kind = "text" | "chapter" | "tag" | "lifecycle" | "skill" | "cert" | "campaign" | "fund" | "bool" | "money" | "num" | "window";
type FieldDef = { k: string; label: string; kind: Kind; group: "Contact" | "Giving" };

const FIELDS: FieldDef[] = [
  { k: "q", label: "Name/email contains", kind: "text", group: "Contact" },
  { k: "chapter_id", label: "Chapter", kind: "chapter", group: "Contact" },
  { k: "tag_id", label: "Has tag", kind: "tag", group: "Contact" },
  { k: "lifecycle_stage", label: "Lifecycle stage", kind: "lifecycle", group: "Contact" },
  { k: "has_skill", label: "Has skill", kind: "skill", group: "Contact" },
  { k: "has_cert", label: "Has certification", kind: "cert", group: "Contact" },
  { k: "do_not_email", label: "Do-not-email", kind: "bool", group: "Contact" },
  { k: "membership_tier", label: "Membership tier", kind: "text", group: "Contact" },
  { k: "windowed_giving_gte", label: "Giving in window ≥ ($)", kind: "window", group: "Giving" },
  { k: "giving_total_gte", label: "Lifetime giving ≥ ($)", kind: "money", group: "Giving" },
  { k: "giving_total_lte", label: "Lifetime giving ≤ ($)", kind: "money", group: "Giving" },
  { k: "gift_count_gte", label: "Lifetime gift count ≥", kind: "num", group: "Giving" },
  { k: "last_gift_within_days", label: "Gave in last N days", kind: "num", group: "Giving" },
  { k: "last_gift_before_days", label: "No gift in N days", kind: "num", group: "Giving" },
  { k: "never_gave", label: "Never donated", kind: "bool", group: "Giving" },
  { k: "has_recurring", label: "Has active recurring gift", kind: "bool", group: "Giving" },
  { k: "gave_to_campaign", label: "Gave to campaign", kind: "campaign", group: "Giving" },
  { k: "gave_to_fund", label: "Gave to fund", kind: "fund", group: "Giving" },
];
const WINDOWS = [
  { v: "this_year", l: "this calendar year" },
  { v: "last_12_months", l: "last 12 months" },
  { v: "last_year", l: "last calendar year" },
  { v: "custom", l: "custom range" },
];
const LIFECYCLES = ["donor", "member", "volunteer", "prospect", "lapsed"];
const defOf = (k: string) => FIELDS.find((f) => f.k === k);
let rseq = 0;

type Row = { id: number; field: string; value: string; window?: string; start?: string; end?: string };

function filterToRows(f: Record<string, unknown>): Row[] {
  const rows: Row[] = [];
  const push = (field: string, value: string, extra?: Partial<Row>) => rows.push({ id: ++rseq, field, value, ...extra });
  for (const [k, v] of Object.entries(f || {})) {
    if (k === "window" || k === "window_start" || k === "window_end" || k === "window_giving_lte" || k === "window_gift_count_gte") continue;
    if (k === "window_giving_gte") {
      push("windowed_giving_gte", String(Number(v) / 100), { window: String(f.window ?? "this_year"), start: String(f.window_start ?? ""), end: String(f.window_end ?? "") });
    } else if (k === "giving_total_gte" || k === "giving_total_lte") {
      push(k, String(Number(v) / 100));
    } else if (typeof v === "boolean") {
      push(k, v ? "true" : "false");
    } else {
      push(k, String(v));
    }
  }
  return rows;
}

function rowsToFilter(rows: Row[]): Record<string, unknown> {
  const f: Record<string, unknown> = {};
  for (const r of rows) {
    const d = defOf(r.field);
    if (!d) continue;
    if (d.kind === "window") {
      const n = parseFloat(r.value);
      if (!isNaN(n)) f.window_giving_gte = Math.round(n * 100);
      f.window = r.window || "this_year";
      if ((r.window || "this_year") === "custom") { if (r.start) f.window_start = r.start; if (r.end) f.window_end = r.end; }
    } else if (d.kind === "money") {
      const n = parseFloat(r.value); if (!isNaN(n)) f[r.field] = Math.round(n * 100);
    } else if (d.kind === "num") {
      const n = parseInt(r.value, 10); if (!isNaN(n)) f[r.field] = n;
    } else if (d.kind === "bool") {
      f[r.field] = r.value === "true";
    } else if (r.value) {
      f[r.field] = r.value;
    }
  }
  return f;
}

export function ConditionBuilder({ value, onChange }: { value: Record<string, unknown>; onChange: (f: Record<string, unknown>) => void }) {
  const [rows, setRows] = useState<Row[]>(() => filterToRows(value));
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => { onChangeRef.current(rowsToFilter(rows)); }, [rows]);

  const chapters = useQuery({ queryKey: ["chapters"], queryFn: api.chapters });
  const tags = useQuery({ queryKey: ["tags"], queryFn: api.tags.list });
  const skills = useQuery({ queryKey: ["skills"], queryFn: api.volunteer.skills });
  const certs = useQuery({ queryKey: ["certs"], queryFn: api.volunteer.certs });
  const funds = useQuery({ queryKey: ["funds"], queryFn: api.fundraising.funds });
  const campaigns = useQuery({ queryKey: ["campaigns"], queryFn: api.fundraising.campaigns });

  const set = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const control = (r: Row) => {
    const d = defOf(r.field);
    if (!d) return null;
    const opts = (items: { id: string; name?: string; label?: string }[]) => (
      <Select value={r.value} onValueChange={(v) => set(r.id, { value: v })}>
        <SelectTrigger className="w-52"><SelectValue placeholder="Choose…" /></SelectTrigger>
        <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label ?? i.name}</SelectItem>)}</SelectContent>
      </Select>
    );
    switch (d.kind) {
      case "text": return <Input className="w-52" value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} placeholder="value…" />;
      case "chapter": return opts(chapters.data ?? []);
      case "tag": return opts(tags.data ?? []);
      case "skill": return opts(skills.data ?? []);
      case "cert": return opts(certs.data ?? []);
      case "campaign": return opts(campaigns.data ?? []);
      case "fund": return opts(funds.data ?? []);
      case "money": return <Input type="number" className="w-52" value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} placeholder="1000" />;
      case "num": return <Input type="number" className="w-52" value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} placeholder="5" />;
      case "bool":
        return (
          <Select value={r.value} onValueChange={(v) => set(r.id, { value: v })}>
            <SelectTrigger className="w-52"><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent><SelectItem value="true">Yes</SelectItem><SelectItem value="false">No</SelectItem></SelectContent>
          </Select>
        );
      case "lifecycle":
        return (
          <Select value={r.value} onValueChange={(v) => set(r.id, { value: v })}>
            <SelectTrigger className="w-52"><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent>{LIFECYCLES.map((l) => <SelectItem key={l} value={l} className="capitalize">{l}</SelectItem>)}</SelectContent>
          </Select>
        );
      case "window":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="number" className="w-28" value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} placeholder="1000" />
            <Select value={r.window ?? "this_year"} onValueChange={(v) => set(r.id, { window: v })}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>{WINDOWS.map((w) => <SelectItem key={w.v} value={w.v}>{w.l}</SelectItem>)}</SelectContent>
            </Select>
            {(r.window ?? "this_year") === "custom" && (
              <>
                <Input type="date" className="w-36" value={r.start ?? ""} onChange={(e) => set(r.id, { start: e.target.value })} />
                <Input type="date" className="w-36" value={r.end ?? ""} onChange={(e) => set(r.id, { end: e.target.value })} />
              </>
            )}
          </div>
        );
    }
  };

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2">
          <Select value={r.field} onValueChange={(v) => set(r.id, { field: v, value: "", window: undefined, start: undefined, end: undefined })}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Contact</div>
              {FIELDS.filter((f) => f.group === "Contact").map((f) => <SelectItem key={f.k} value={f.k}>{f.label}</SelectItem>)}
              <div className="mt-1 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Giving / fundraising</div>
              {FIELDS.filter((f) => f.group === "Giving").map((f) => <SelectItem key={f.k} value={f.k}>{f.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {control(r)}
          <Button variant="ghost" size="icon" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}><X className="h-4 w-4" /></Button>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, { id: ++rseq, field: "windowed_giving_gte", value: "", window: "this_year" }])}>
        <Plus className="h-4 w-4" /> Add condition
      </Button>
    </div>
  );
}
