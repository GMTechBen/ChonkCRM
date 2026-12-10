// Feature catalog — the single source of truth for the Functionality Map.
//
// Each module is a node on the map; `deps` are the edges (a module points at the
// modules it builds on). Toggling a module off is non-destructive: it only hides
// the module's nav items and gates its routes (data is untouched). A module is
// "effectively" on only when it is enabled AND every dependency is effectively on
// — so disabling a parent cascades visually to its dependents.
//
// `routes` are path prefixes used to (a) gate direct navigation and (b) filter the
// sidebar. The central hub + a few essentials are `locked` (can never be disabled).

import {
  LayoutDashboard, Users, BarChart3, CheckSquare, Layers, MapPin, ShieldCheck,
  Heart, Radio, Target, Award, HandCoins, Calendar, IdCard, HandHeart, Briefcase,
  ClipboardList, Store, Gift, FileText, Mail, Zap, Sparkles, Settings,
  type LucideIcon,
} from "lucide-react";

export type GroupId =
  | "core" | "overview" | "people" | "fundraising" | "programs" | "community" | "marketing";

export interface GroupDef {
  id: GroupId;
  label: string;
  /** Accent color for nodes in this group (forest-green theme friendly). */
  color: string;
}

export interface ModuleDef {
  id: string;
  title: string;
  /** One-line description shown in the detail panel. */
  blurb: string;
  group: GroupId;
  /** Module ids this one builds on (drawn as edges toward the dependency). */
  deps: string[];
  /** Path prefixes this module owns — gated + filtered when disabled. */
  routes: string[];
  icon: LucideIcon;
  /** Locked modules form the CRM core and can never be turned off. */
  locked?: boolean;
}

export const GROUPS: GroupDef[] = [
  { id: "core", label: "Core", color: "#166534" },
  { id: "overview", label: "Overview", color: "#475569" },
  { id: "people", label: "People", color: "#15803d" },
  { id: "fundraising", label: "Fundraising", color: "#b45309" },
  { id: "programs", label: "Programs", color: "#0e7490" },
  { id: "community", label: "Community", color: "#7c3aed" },
  { id: "marketing", label: "Marketing", color: "#be123c" },
];

export const GROUP_BY_ID: Record<string, GroupDef> =
  Object.fromEntries(GROUPS.map((g) => [g.id, g]));

// CONTACTS is the hub every other module depends on (directly or transitively).
export const HUB_ID = "contacts";

export const MODULES: ModuleDef[] = [
  // ---- Core (locked) ----
  { id: "contacts", title: "Contacts & Lists", group: "core", locked: true, deps: [], icon: Users,
    routes: ["/contacts", "/lists", "/segments"],
    blurb: "The CRM core: every person & org, their tags, custom fields, static lists and smart segments. Everything else hangs off contacts." },
  { id: "dashboard", title: "Dashboard", group: "core", locked: true, deps: ["contacts"], icon: LayoutDashboard,
    routes: ["/"],
    blurb: "The staff home dashboard with customizable widgets." },
  { id: "settings", title: "Settings", group: "core", locked: true, deps: ["contacts"], icon: Settings,
    routes: ["/settings"],
    blurb: "Admin hub: users, roles, teams, API keys, webhooks, connectors, custom fields, and this map." },

  // ---- Overview ----
  { id: "tasks", title: "Tasks", group: "overview", deps: ["contacts"], icon: CheckSquare,
    routes: ["/tasks"],
    blurb: "Assignable to-dos and reminders — the gift-officer workflow backbone." },
  { id: "reports", title: "Reports", group: "overview", deps: ["contacts"], icon: BarChart3,
    routes: ["/reports"],
    blurb: "Cross-module reporting and saved analytics." },

  // ---- People ----
  { id: "tiers", title: "Donor Levels", group: "people", deps: ["fundraising"], icon: Layers,
    routes: ["/donor-levels"],
    blurb: "An ordered donor-tier ladder; a reconciler promotes/demotes contacts as giving changes." },
  { id: "chapters", title: "Chapters", group: "people", deps: ["contacts"], icon: MapPin,
    routes: ["/chapters"],
    blurb: "Geographic/chapter rollups of membership, giving, and volunteer engagement." },
  { id: "datahealth", title: "Data Health", group: "people", deps: ["contacts"], icon: ShieldCheck,
    routes: ["/data-health"],
    blurb: "Duplicate detection and data-quality tooling across the contact base." },

  // ---- Fundraising ----
  { id: "fundraising", title: "Fundraising", group: "fundraising", deps: ["contacts"], icon: Heart,
    routes: ["/fundraising", "/campaigns", "/donation-pages", "/orders"],
    blurb: "Funds, campaigns, the unified order model (gifts), recurring plans, refunds, and receipts." },
  { id: "livegiving", title: "Live Events", group: "fundraising", deps: ["fundraising"], icon: Radio,
    routes: ["/live-fundraising"],
    blurb: "Real-time gala / raise-the-paddle moments: thermometer, fund-a-need, ticker, leaderboard." },
  { id: "pipeline", title: "Pipeline", group: "fundraising", deps: ["fundraising"], icon: Target,
    routes: ["/pipeline", "/opportunities"],
    blurb: "Moves-management for major gifts: prospects move through cultivation stages toward a gift." },
  { id: "grants", title: "Grants", group: "fundraising", deps: ["fundraising"], icon: Award,
    routes: ["/grants"],
    blurb: "Foundation/government grant pipeline from prospect through award, reporting, and close." },
  { id: "pledges", title: "Pledges", group: "fundraising", deps: ["fundraising"], icon: HandCoins,
    routes: ["/pledges"],
    blurb: "Multi-installment pledges; scheduled installments recorded as real gifts as they're paid." },

  // ---- Programs ----
  { id: "events", title: "Events", group: "programs", deps: ["contacts"], icon: Calendar,
    routes: ["/events"],
    blurb: "Events, occurrences, pricing, promo codes, registrations, capacity/waitlist, and check-in." },
  { id: "membership", title: "Memberships", group: "programs", deps: ["contacts"], icon: IdCard,
    routes: ["/memberships", "/membership-forms"],
    blurb: "Membership types and memberships, with status computed from dates and grace periods." },
  { id: "volunteer", title: "Volunteers", group: "programs", deps: ["contacts"], icon: HandHeart,
    routes: ["/volunteers"],
    blurb: "Skills, roles, opportunities, shifts, signups, and an hours ledger fed by check-in." },
  { id: "cases", title: "Cases", group: "programs", deps: ["contacts"], icon: Briefcase,
    routes: ["/cases"],
    blurb: "Case management: a tracked matter tied to a contact with status workflow and assignee." },
  { id: "surveys", title: "Surveys", group: "programs", deps: ["contacts"], icon: ClipboardList,
    routes: ["/surveys"],
    blurb: "Surveys and petitions; public submissions feed back as matched-or-created contacts." },
  { id: "commerce", title: "Store", group: "programs", deps: ["fundraising"], icon: Store,
    routes: ["/store"],
    blurb: "Merch storefront — products, variants, inventory, carts, checkout — on the shared order ledger." },
  { id: "giftcards", title: "Gift Cards", group: "programs", deps: ["commerce"], icon: Gift,
    routes: ["/gift-cards"],
    blurb: "Gift card issuance and fulfillment against the store." },

  // ---- Community ----
  { id: "content", title: "Content", group: "community", deps: ["contacts"], icon: FileText,
    routes: ["/content"],
    blurb: "Gated Community Hub content — perks, resources, announcements — served to the member portal." },
  { id: "badges", title: "Badges", group: "community", deps: ["volunteer"], icon: Award,
    routes: ["/badges"],
    blurb: "Certification badges (bronze/silver/gold) earned through volunteering." },

  // ---- Marketing ----
  { id: "comms", title: "Communications", group: "marketing", deps: ["contacts"], icon: Mail,
    routes: ["/comms", "/templates"],
    blurb: "Email/SMS templates, transactional sends, engagement scoring, and preferences/unsubscribe." },
  { id: "automations", title: "Automations", group: "marketing", deps: ["comms"], icon: Zap,
    routes: ["/automations", "/journeys"],
    blurb: "Loops-style journey/drip engine and rule-based automations layered on Communications." },
  { id: "ai", title: "Ask AI", group: "marketing", deps: ["contacts"], icon: Sparkles,
    routes: ["/ask-ai"],
    blurb: "Semantic search, donor insights, email drafting, and natural-language “ask your CRM” (RAG)." },
];

export const MODULE_BY_ID: Record<string, ModuleDef> =
  Object.fromEntries(MODULES.map((m) => [m.id, m]));

export type Modules = Record<string, boolean>;

/** Raw toggle state: locked always on; absent key = on (default-on). */
export function isEnabled(modules: Modules | undefined, id: string): boolean {
  const def = MODULE_BY_ID[id];
  if (def?.locked) return true;
  return modules?.[id] !== false;
}

/**
 * Effective state resolves dependencies: a module is effectively on only when it
 * is enabled and all its deps are effectively on. Returns a map keyed by id.
 */
export function computeEffective(modules: Modules | undefined): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const visiting = new Set<string>();
  const resolve = (id: string): boolean => {
    if (id in out) return out[id];
    if (visiting.has(id)) return true; // cycle guard (catalog is acyclic)
    visiting.add(id);
    const def = MODULE_BY_ID[id];
    const self = isEnabled(modules, id);
    const deps = def ? def.deps.every(resolve) : true;
    visiting.delete(id);
    return (out[id] = self && deps);
  };
  MODULES.forEach((m) => resolve(m.id));
  return out;
}

/** The module that owns a given path (longest route-prefix match), if any. */
export function moduleForPath(pathname: string): ModuleDef | undefined {
  let best: ModuleDef | undefined;
  let bestLen = -1;
  for (const m of MODULES) {
    for (const r of m.routes) {
      const match = r === "/" ? pathname === "/" : pathname === r || pathname.startsWith(r + "/") || pathname.startsWith(r + "?");
      if (match && r.length > bestLen) { best = m; bestLen = r.length; }
    }
  }
  return best;
}

/** Whether a given admin path is reachable under the current module toggles. */
export function isPathEnabled(modules: Modules | undefined, pathname: string): boolean {
  const m = moduleForPath(pathname);
  if (!m) return true; // unmapped paths (login, public, etc.) are never gated
  return computeEffective(modules)[m.id] !== false;
}

// ---- Role access layer ------------------------------------------------------
// Each module maps to a permission "module" (keys are `<perm>.read|write`, with
// `<perm>.*` and superuser `*` as wildcards). Several map modules share one
// permission (Fundraising + Live Events both gate on `donations`), so editing one
// moves the shared permission. Modules absent here have no dedicated permission —
// they're core or governed by a parent — and aren't access-editable.
export const PERM_MODULE: Record<string, string> = {
  settings: "admin",
  contacts: "contacts",
  datahealth: "contacts",
  tasks: "tasks",
  tiers: "tiers",
  fundraising: "donations",
  livegiving: "donations",
  pipeline: "pipeline",
  grants: "grants",
  pledges: "pledges",
  events: "events",
  membership: "memberships",
  volunteer: "volunteers",
  badges: "volunteers",
  cases: "cases",
  surveys: "surveys",
  commerce: "commerce",
  giftcards: "commerce",
  comms: "comms",
  automations: "automations",
  ai: "ai",
};

export type Access = "none" | "read" | "write";

export const hasSuperuser = (perms: string[]) => perms.includes("*");

/** The access level a role's permission set grants to a module (null = no dedicated perm). */
export function accessOf(perms: string[], moduleId: string): Access | null {
  const pm = PERM_MODULE[moduleId];
  if (!pm) return null;
  if (perms.includes("*")) return "write";
  if (pm === "admin") return perms.includes("admin") ? "write" : "none";
  if (perms.includes(`${pm}.*`) || perms.includes(`${pm}.write`)) return "write";
  if (perms.includes(`${pm}.read`)) return "read";
  return "none";
}

/** Recompute a role's permission list after setting one module's access level. */
export function withAccess(perms: string[], moduleId: string, level: Access): string[] {
  const pm = PERM_MODULE[moduleId];
  if (!pm) return perms;
  const stripped = perms.filter(
    (p) => p !== `${pm}.read` && p !== `${pm}.write` && p !== `${pm}.*` && !(pm === "admin" && p === "admin"),
  );
  if (level === "none") return stripped;
  if (pm === "admin") return [...stripped, "admin"];
  if (level === "read") return [...stripped, `${pm}.read`];
  return [...stripped, `${pm}.read`, `${pm}.write`];
}

/** The ordered access levels a module supports (admin perm is binary). */
export const accessOrder = (moduleId: string): Access[] =>
  PERM_MODULE[moduleId] === "admin" ? ["none", "write"] : ["none", "read", "write"];

/** Other modules that share this module's permission (so editing one moves both). */
export function sharesPermWith(moduleId: string): ModuleDef[] {
  const pm = PERM_MODULE[moduleId];
  if (!pm) return [];
  return MODULES.filter((m) => m.id !== moduleId && PERM_MODULE[m.id] === pm);
}
