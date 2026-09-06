import { X, ListFilter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

export type FilterField<T> = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  multi?: boolean; // getValue returns an array (e.g. tag ids) — match if it includes the value
  getValue: (row: T) => string | string[] | null | undefined;
};
export type ActiveFilter = { key: string; value: string };

// applyFilters narrows rows to those matching every active filter (AND semantics).
export function applyFilters<T>(rows: T[], filters: ActiveFilter[], fields: FilterField<T>[]): T[] {
  if (filters.length === 0) return rows;
  return rows.filter((row) =>
    filters.every((f) => {
      const field = fields.find((x) => x.key === f.key);
      if (!field) return true;
      const v = field.getValue(row);
      return field.multi ? Array.isArray(v) && v.includes(f.value) : v === f.value;
    }),
  );
}

// FilterBar renders Attio-style filter chips — "Field is [value] ×" — plus an
// "Add filter" menu. Purely presentational; the parent owns the filter state and
// applies it (via applyFilters) to its data.
export function FilterBar<T>({
  fields,
  filters,
  onChange,
}: {
  fields: FilterField<T>[];
  filters: ActiveFilter[];
  onChange: (filters: ActiveFilter[]) => void;
}) {
  const setValue = (i: number, value: string) =>
    onChange(filters.map((f, idx) => (idx === i ? { ...f, value } : f)));
  const remove = (i: number) => onChange(filters.filter((_, idx) => idx !== i));
  const add = (key: string) => {
    const field = fields.find((x) => x.key === key);
    onChange([...filters, { key, value: field?.options[0]?.value ?? "" }]);
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {filters.map((f, i) => {
        const field = fields.find((x) => x.key === f.key);
        if (!field) return null;
        return (
          <div key={i} className="flex items-center gap-1 rounded-lg border bg-card py-0.5 pl-2 pr-1 text-xs shadow-xs">
            <span className="text-muted-foreground">{field.label}</span>
            <span className="text-muted-foreground/50">is</span>
            <Select value={f.value} onValueChange={(v) => setValue(i, v)}>
              <SelectTrigger className="h-6 border-0 bg-transparent px-1 text-xs font-medium shadow-none focus:ring-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {field.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              onClick={() => remove(i)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="Remove filter"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 gap-1 border-dashed text-xs text-muted-foreground">
            <ListFilter className="h-3.5 w-3.5" /> Add filter
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {fields.map((field) => (
            <DropdownMenuItem key={field.key} onClick={() => add(field.key)}>{field.label}</DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {filters.length > 0 && (
        <button onClick={() => onChange([])} className="text-xs text-muted-foreground hover:text-foreground">
          Clear all
        </button>
      )}
    </div>
  );
}
