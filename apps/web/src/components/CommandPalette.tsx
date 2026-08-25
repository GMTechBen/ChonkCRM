import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, Users, Heart, Calendar, Store, HandHeart, Mail, Sparkles, Settings, CheckSquare, Award, UserPlus, ListPlus, BarChart3 } from "lucide-react";
import { api } from "@/lib/api";
import { CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";

const createCommands = [
  { label: "New contact", to: "/contacts?new=1", icon: UserPlus },
  { label: "New task", to: "/tasks?new=1", icon: ListPlus },
  { label: "New grant", to: "/grants", icon: Award },
];

const navCommands = [
  { label: "Dashboard", to: "/", icon: LayoutDashboard },
  { label: "Tasks", to: "/tasks", icon: CheckSquare },
  { label: "Reports", to: "/reports", icon: BarChart3 },
  { label: "Contacts", to: "/contacts", icon: Users },
  { label: "Fundraising", to: "/fundraising", icon: Heart },
  { label: "Grants", to: "/grants", icon: Award },
  { label: "Events", to: "/events", icon: Calendar },
  { label: "Store", to: "/store", icon: Store },
  { label: "Volunteers", to: "/volunteers", icon: HandHeart },
  { label: "Communications", to: "/comms", icon: Mail },
  { label: "Ask AI", to: "/ask-ai", icon: Sparkles },
  { label: "Settings", to: "/settings", icon: Settings },
];

/** ⌘K palette: jump to any section or search contacts by name/email. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const results = useQuery({
    queryKey: ["cmdk-contacts", q],
    queryFn: () => api.contacts.search(q, 6),
    enabled: open && q.trim().length > 1,
  });

  const go = (to: string) => {
    setOpen(false);
    setQ("");
    navigate(to);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search contacts or jump to…" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        {(results.data?.contacts?.length ?? 0) > 0 && (
          <CommandGroup heading="Contacts">
            {results.data!.contacts.map((c) => (
              <CommandItem key={c.id} value={`contact-${c.id}-${c.display_name}`} onSelect={() => go(`/contacts/${c.id}`)}>
                <Users className="text-muted-foreground" />
                <span>{c.display_name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Create">
          {createCommands.map((n) => (
            <CommandItem key={n.to} value={`create-${n.label}`} onSelect={() => go(n.to)}>
              <n.icon className="text-primary" />
              <span>{n.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Go to">
          {navCommands.map((n) => (
            <CommandItem key={n.to} value={`nav-${n.label}`} onSelect={() => go(n.to)}>
              <n.icon className="text-muted-foreground" />
              <span>{n.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
