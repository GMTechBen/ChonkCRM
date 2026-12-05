import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Menu, X, Home, Calendar, Store, IdCard, Heart, ChevronDown,
  FileText, Gift, BookOpen, Megaphone, LogIn,
} from "lucide-react";
import { api, type PublicContentSection } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { CartButton } from "@/components/CartButton";
import { publicSite } from "@/lib/publicSite";

// A small curated map from the lucide icon names used by content sections to
// their components (there is no dynamic lucide import helper in this app). Falls
// back to FileText for anything unmapped.
const sectionIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  gift: Gift,
  "book-open": BookOpen,
  megaphone: Megaphone,
};
const sectionIcon = (name?: string) => sectionIcons[name ?? ""] ?? FileText;

// Donate has no public landing of its own to discover, so point it at /join
// (which offers giving + membership) — same target the home hero uses.
// TODO: point to the org's primary donation page.
const DONATE_TO = "/join";

const primaryLinks = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/e", label: "Events", icon: Calendar },
  { to: "/shop", label: "Shop", icon: Store },
  { to: "/join", label: "Join", icon: IdCard },
  { to: DONATE_TO, label: "Donate", icon: Heart },
];

// PublicNav is the shared top navigation for every public (unauthenticated)
// Chonk page. It renders the primary links plus a "Pages" grouping built from the
// admin-authored public content sections. Horizontal on desktop; a Menu toggle
// opens a dropdown panel on mobile.
export function PublicNav() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const content = useQuery({ queryKey: ["public-content"], queryFn: api.publicContent });
  const sections = (content.data ?? []).filter((s) => s.items.length > 0);

  const isActive = (to: string) => pathname === to || pathname.startsWith(to + "/");

  // Model B (companion): a separate marketing site owns the home — drop the in-app
  // "Home" link and point the logo at the marketing site.
  const links = publicSite.standalone ? primaryLinks : primaryLinks.filter((l) => l.to !== "/home");
  const logoTo = publicSite.standalone ? "/home" : (publicSite.marketingUrl || "/e");
  const logoExternal = /^https?:\/\//.test(logoTo);

  return (
    <nav className="border-b bg-background">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
        {logoExternal ? (
          <a href={logoTo} className="mr-2 flex items-center gap-2">
            <img src="/chonk-mark.svg" alt="" className="h-7 w-auto" />
            <span className="text-sm font-semibold tracking-tight">Chonk</span>
          </a>
        ) : (
          <Link to={logoTo} className="mr-2 flex items-center gap-2">
            <img src="/chonk-mark.svg" alt="" className="h-7 w-auto" />
            <span className="text-sm font-semibold tracking-tight">Chonk</span>
          </Link>
        )}

        {/* Desktop links */}
        <div className="ml-auto hidden items-center gap-1 sm:flex">
          {links.map((l) => {
            const Icon = l.icon;
            return (
              <Link
                key={l.to}
                to={l.to}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  isActive(l.to) ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" /> {l.label}
              </Link>
            );
          })}

          {sections.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none">
                <FileText className="h-4 w-4" /> Pages <ChevronDown className="h-3.5 w-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {sections.map((sec, i) => (
                  <PageGroup key={sec.key} section={sec} divider={i > 0} />
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {publicSite.portalUrl && (
            <a
              href={publicSite.portalUrl}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LogIn className="h-4 w-4" /> Log in
            </a>
          )}
        </div>

        {/* Cart indicator + drawer (always visible) */}
        <CartButton className="ml-auto sm:ml-1" />

        {/* Mobile toggle */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
          className="inline-flex items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground sm:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile dropdown panel */}
      {open && (
        <div className="border-t px-4 py-3 sm:hidden">
          <div className="flex flex-col gap-1">
            {links.map((l) => {
              const Icon = l.icon;
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium",
                    isActive(l.to) ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  <Icon className="h-4 w-4" /> {l.label}
                </Link>
              );
            })}
            {publicSite.portalUrl && (
              <a
                href={publicSite.portalUrl}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
              >
                <LogIn className="h-4 w-4" /> Log in
              </a>
            )}
            {sections.map((sec) => {
              const Icon = sectionIcon(sec.icon);
              return (
                <div key={sec.key} className="mt-2">
                  <div className="flex items-center gap-2 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Icon className="h-3.5 w-3.5" /> {sec.label}
                  </div>
                  {sec.items.map((it) => (
                    <Link
                      key={it.slug}
                      to={`/p/${it.slug}`}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "block rounded-md px-3 py-2 text-sm",
                        isActive(`/p/${it.slug}`) ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {it.title}
                    </Link>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </nav>
  );
}

function PageGroup({ section, divider }: { section: PublicContentSection; divider: boolean }) {
  const Icon = sectionIcon(section.icon);
  return (
    <>
      {divider && <DropdownMenuSeparator />}
      <DropdownMenuLabel className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {section.label}
      </DropdownMenuLabel>
      {section.items.map((it) => (
        <DropdownMenuItem key={it.slug} asChild>
          <Link to={`/p/${it.slug}`} className="cursor-pointer">{it.title}</Link>
        </DropdownMenuItem>
      ))}
    </>
  );
}
