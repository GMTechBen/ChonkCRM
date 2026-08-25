import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

// ContactPicker: type-ahead search that yields a selected contact id + name.
export function ContactPicker({ value, onChange }: {
  value: { id: string; name: string } | null;
  onChange: (v: { id: string; name: string } | null) => void;
}) {
  const [q, setQ] = useState("");
  const results = useQuery({ queryKey: ["picker", q], queryFn: () => api.contacts.search(q, 6), enabled: q.trim().length > 1 && !value });

  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
        <span className="font-medium">{value.name}</span>
        <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => onChange(null)}><X className="h-4 w-4" /></Button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts…" />
      {q.trim().length > 1 && (results.data?.contacts.length ?? 0) > 0 && (
        <ul className="absolute z-50 mt-1 max-h-48 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md">
          {results.data!.contacts.map((c) => (
            <li key={c.id}>
              <button className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => { onChange({ id: c.id, name: c.display_name }); setQ(""); }}>
                {c.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
