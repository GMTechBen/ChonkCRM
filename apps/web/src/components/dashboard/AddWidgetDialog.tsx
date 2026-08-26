import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WIDGETS, CATEGORIES, hasPerm } from "./registry";

export function AddWidgetDialog({ open, onClose, existing, perms, onAdd }: {
  open: boolean; onClose: () => void; existing: Set<string>; perms: string[]; onAdd: (type: string) => void;
}) {
  const available = WIDGETS.filter((w) => hasPerm(perms, w.perm) && !existing.has(w.type));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[80vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Add a widget</DialogTitle></DialogHeader>
        {available.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">All available widgets are already on your dashboard.</p>
        ) : (
          <div className="space-y-4">
            {CATEGORIES.map((cat) => {
              const items = available.filter((w) => w.category === cat);
              if (!items.length) return null;
              return (
                <div key={cat}>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{cat}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((w) => (
                      <button key={w.type} onClick={() => onAdd(w.type)}
                        className="flex items-center gap-2 rounded-md border p-2 text-left text-sm transition-colors hover:border-primary/50 hover:bg-accent/40">
                        <w.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{w.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
