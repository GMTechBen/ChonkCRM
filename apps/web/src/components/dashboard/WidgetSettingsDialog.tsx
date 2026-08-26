import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type SettingDef } from "./registry";

export function WidgetSettingsDialog({ open, onClose, title, settings, config, onChange }: {
  open: boolean; onClose: () => void; title: string; settings: SettingDef[];
  config: Record<string, unknown>; onChange: (c: Record<string, unknown>) => void;
}) {
  const val = (s: SettingDef) => (config[s.key] ?? s.default);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {settings.map((s) => (
            <div key={s.key} className="space-y-1">
              <Label className="text-xs">{s.label}</Label>
              {s.type === "select" ? (
                <Select value={String(val(s))} onValueChange={(v) => onChange({ ...config, [s.key]: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{s.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              ) : (
                <Input type="number" value={String(val(s))} min={s.min} max={s.max}
                  onChange={(e) => onChange({ ...config, [s.key]: Number(e.target.value) })} />
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
