import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard, Users, ListFilter, Heart, Calendar, HandHeart, Store,
  Mail, Sparkles, Settings, Search, Menu, LogOut, IdCard, BarChart3, Filter, Moon, Sun, Award, CheckSquare, ShieldCheck, HandCoins, Briefcase, Target, ClipboardList, MapPin, Zap, Layers, FileText, Gift, Radio, Network,
} from "lucide-react";
import { api, token } from "@/lib/api";
import { isPathEnabled } from "@/lib/modules";
import { getTheme, toggleTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { CommandPalette } from "@/components/CommandPalette";
import { AskPanel } from "@/components/AskPanel";

type SubItem = { to: string; label: string };
type NavItem = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; children?: SubItem[] };
type NavGroup = { heading: string; items: NavItem[] };

const groups: NavGroup[] = [
  {
    heading: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard },
      { to: "/tasks", label: "Tasks", icon: CheckSquare },
      { to: "/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    heading: "People",
    items: [
      { to: "/contacts", label: "Contacts", icon: Users },
      { to: "/lists", label: "Lists", icon: ListFilter },
      { to: "/segments", label: "Segment builder", icon: Filter },
      { to: "/donor-levels", label: "Donor Levels", icon: Layers },
      { to: "/chapters", label: "Chapters", icon: MapPin },
      { to: "/data-health", label: "Data Health", icon: ShieldCheck },
    ],
  },
  {
    heading: "Fundraising",
    items: [
      {
        to: "/fundraising", label: "Fundraising", icon: Heart,
        children: [
          { to: "/fundraising?tab=gifts", label: "Gifts" },
          { to: "/fundraising?tab=campaigns", label: "Campaigns" },
          { to: "/fundraising?tab=funds", label: "Funds" },
          { to: "/fundraising?tab=pages", label: "Donation Forms" },
        ],
      },
      { to: "/live-fundraising", label: "Live Events", icon: Radio },
      { to: "/pipeline", label: "Pipeline", icon: Target },
      { to: "/grants", label: "Grants", icon: Award },
      { to: "/pledges", label: "Pledges", icon: HandCoins },
    ],
  },
  {
    heading: "Programs",
    items: [
      { to: "/events", label: "Events", icon: Calendar },
      {
        to: "/memberships", label: "Memberships", icon: IdCard,
        children: [
          { to: "/memberships?tab=types", label: "Tiers" },
          { to: "/memberships?tab=forms", label: "Signup Forms" },
        ],
      },
      { to: "/volunteers", label: "Volunteers", icon: HandHeart },
      { to: "/cases", label: "Cases", icon: Briefcase },
      { to: "/surveys", label: "Surveys", icon: ClipboardList },
      { to: "/store", label: "Store", icon: Store },
      { to: "/gift-cards", label: "Gift Cards", icon: Gift },
    ],
  },
  {
    heading: "Community",
    items: [
      { to: "/content", label: "Content", icon: FileText },
      { to: "/badges", label: "Badges", icon: Award },
    ],
  },
  {
    heading: "Marketing",
    items: [
      {
        to: "/comms", label: "Communications", icon: Mail,
        children: [
          { to: "/comms?tab=templates", label: "Email Templates" },
          { to: "/comms?tab=journeys", label: "Journeys" },
          { to: "/comms/analytics", label: "Email Analytics" },
        ],
      },
      { to: "/automations", label: "Automations", icon: Zap },
      { to: "/ask-ai", label: "Ask AI", icon: Sparkles },
    ],
  },
  {
    heading: "Admin",
    items: [
      { to: "/settings", label: "Settings", icon: Settings },
      { to: "/settings/map", label: "Functionality Map", icon: Network },
    ],
  },
];

function isActive(pathname: string, to: string) {
  const base = to.split("?")[0];
  return base === "/" ? pathname === "/" : pathname.startsWith(base);
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const loc = useLocation();
  const current = loc.pathname + loc.search;
  // Hide nav for modules the super-admin has switched off. While settings load,
  // modules is undefined and everything shows (default-on) — no flicker of hiding.
  const org = useQuery({ queryKey: ["org-settings"], queryFn: api.admin.orgSettings, staleTime: 60_000 });
  const mods = org.data?.modules;
  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      {groups.map((g) => {
        const items = g.items.filter((n) => isPathEnabled(mods, n.to));
        if (items.length === 0) return null;
        return (
        <div key={g.heading}>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">{g.heading}</p>
          <div className="space-y-0.5">
            {items.map((n) => {
              const active = isActive(loc.pathname, n.to);
              return (
                <div key={n.to}>
                  <Link
                    to={n.to}
                    onClick={onNavigate}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                    )}
                  >
                    <n.icon className={cn("h-4 w-4", active && "text-primary")} />
                    {n.label}
                  </Link>
                  {n.children && active && (
                    <div className="ml-6 mt-0.5 space-y-0.5 border-l border-sidebar-border pl-2">
                      {n.children.map((s) => {
                        const subActive = current === s.to || (loc.pathname.startsWith(s.to.split("?")[0]) && loc.search === "?" + s.to.split("?")[1]);
                        return (
                          <Link key={s.to} to={s.to} onClick={onNavigate}
                            className={cn("block rounded-md px-3 py-1.5 text-sm transition-colors",
                              subActive ? "font-medium text-primary" : "text-sidebar-foreground/60 hover:text-sidebar-foreground")}>
                            {s.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex h-14 shrink-0 items-center border-b border-sidebar-border px-5">
      <img src="/chonk-logo-notag.svg" alt="Chonk CRM" className="h-9 w-auto" />
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [theme, setTheme] = useState(getTheme());
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const initials = (me.data?.email ?? "?").slice(0, 2).toUpperCase();

  // When viewing a single contact, scope the Ask panel to that record.
  const loc = useLocation();
  const scopedId = loc.pathname.match(/^\/contacts\/([0-9a-fA-F-]{36})$/)?.[1];
  const scoped = useQuery({
    queryKey: ["ask-scope", scopedId],
    queryFn: () => api.contacts.get(scopedId!),
    enabled: !!scopedId,
  });
  const askContext = scopedId && scoped.data ? { id: scopedId, name: scoped.data.display_name } : null;

  // ⌘J / Ctrl-J toggles the docked AI assistant.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAskOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <CommandPalette />
      <AskPanel open={askOpen} onClose={() => setAskOpen(false)} context={askContext} />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <Brand />
        <SidebarNav />
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="md:pl-60">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
          </Sheet>

          <button
            onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))}
            className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted"
          >
            <Search className="h-4 w-4" />
            <span>Search…</span>
            <kbd className="ml-auto hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">⌘K</kbd>
          </button>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAskOpen(true)}
              className="gap-1.5 text-muted-foreground"
            >
              <Sparkles className="h-4 w-4 text-brand" />
              <span className="hidden sm:inline">Ask AI</span>
              <kbd className="ml-0.5 hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">⌘J</kbd>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="rounded-full">
                  <Avatar>
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="text-sm font-medium">{me.data?.email ?? "…"}</div>
                  <div className="text-xs font-normal text-muted-foreground">
                    {me.data?.roles?.join(", ") || "staff"}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={(e) => { e.preventDefault(); setTheme(toggleTheme()); }}>
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  {theme === "dark" ? "Light mode" : "Dark mode"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { token.clear(); navigate("/login"); }}>
                  <LogOut className="h-4 w-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto max-w-7xl p-6">{children}</main>
      </div>
    </div>
  );
}
