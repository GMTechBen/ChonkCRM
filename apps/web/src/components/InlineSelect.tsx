import { useState } from "react";
import { Pencil } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// InlineSelect renders a read-only display that turns into a dropdown on click —
// Attio-style edit-in-place. It stops event propagation so clicking to edit does
// not trigger the row's navigation, and saves on selection.
export function InlineSelect({
  value,
  options,
  onSave,
  renderValue,
  placeholder = "Set…",
}: {
  value?: string | null;
  options: { value: string; label: string }[];
  onSave: (v: string) => void | Promise<unknown>;
  renderValue?: (v?: string | null) => React.ReactNode;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (editing) {
    return (
      <div onClick={stop} className="min-w-[9rem]">
        <Select
          defaultValue={value ?? undefined}
          open
          onOpenChange={(o) => !o && setEditing(false)}
          onValueChange={async (v) => {
            if (v === value) return setEditing(false);
            setSaving(true);
            try {
              await onSave(v);
            } finally {
              setSaving(false);
              setEditing(false);
            }
          }}
        >
          <SelectTrigger className="h-7 text-xs" onClick={stop}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent onClick={stop}>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        stop(e);
        setEditing(true);
      }}
      className={cn(
        "group/edit -mx-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-accent",
        saving && "opacity-50",
      )}
      title="Click to edit"
    >
      {renderValue ? renderValue(value) : <span>{value || placeholder}</span>}
      <Pencil className="h-3 w-3 text-muted-foreground opacity-0 transition-opacity group-hover/edit:opacity-100" />
    </button>
  );
}
