import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Printer, Lock, Check, X, ArrowUpRight, RotateCcw, CircleSlash, Eye, PenLine, Minus, Ban,
  type LucideIcon,
} from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { api, type OrgSettings, type AdminRole } from "@/lib/api";
import { Layout } from "@/components/Layout";
import {
  MODULES, GROUPS, GROUP_BY_ID, MODULE_BY_ID, HUB_ID, PERM_MODULE,
  computeEffective, isEnabled, accessOf, withAccess, accessOrder, hasSuperuser, sharesPermWith,
  type GroupDef, type ModuleDef, type Modules, type Access,
} from "@/lib/modules";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// ---- Deterministic clustered layout ----------------------------------------
const VB_W = 1380;
const VB_H = 900;
const CX = 690;
const CY = 450;
const EX = 452;
const EY = 316;
const CELL_W = 110;
const CELL_H = 92;
const HUB_R = 48;
const NODE_R = 26;

function gridCols(n: number): number {
  if (n <= 4) return n;
  if (n <= 6) return 3;
  return 4;
}

interface Placed { def: ModuleDef; x: number; y: number }
interface Cluster {
  g: GroupDef;
  cx: number; cy: number;
  nodes: Placed[];
  box: { x: number; y: number; w: number; h: number };
}

function layout(): { clusters: Cluster[]; hub: Placed } {
  const defs = GROUPS
    .map((g) => ({ g, mods: MODULES.filter((m) => m.group === g.id && m.id !== HUB_ID) }))
    .filter((x) => x.mods.length > 0)
    .map(({ g, mods }) => {
      const cols = gridCols(mods.length);
      const rows = Math.ceil(mods.length / cols);
      const br = Math.hypot(cols * CELL_W, rows * CELL_H) / 2;
      return { g, mods, cols, rows, br };
    });

  const total = defs.reduce((n, d) => n + d.br, 0);
  const TWO_PI = Math.PI * 2;
  const GAP = (4 * Math.PI) / 180;

  const clusters: Cluster[] = [];
  let cursor = -Math.PI / 2;
  for (const { g, mods, cols, rows, br } of defs) {
    const span = (br / total) * (TWO_PI - defs.length * GAP);
    const center = cursor + GAP / 2 + span / 2;
    cursor += span + GAP;

    const ccx = CX + EX * Math.cos(center);
    const ccy = CY + EY * Math.sin(center);

    const nodes: Placed[] = mods.map((def, i) => {
      const r = Math.floor(i / cols);
      const c = i - r * cols;
      const itemsInRow = Math.min(cols, mods.length - r * cols);
      const dx = (c - (itemsInRow - 1) / 2) * CELL_W;
      const dy = (r - (rows - 1) / 2) * CELL_H;
      return { def, x: ccx + dx, y: ccy + dy };
    });

    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const box = {
      x: Math.min(...xs) - NODE_R - 14,
      y: Math.min(...ys) - NODE_R - 30,
      w: Math.max(...xs) - Math.min(...xs) + (NODE_R + 14) * 2,
      h: Math.max(...ys) - Math.min(...ys) + NODE_R + 14 + NODE_R + 26,
    };
    clusters.push({ g, cx: ccx, cy: ccy, nodes, box });
  }
  return { clusters, hub: { def: MODULE_BY_ID[HUB_ID], x: CX, y: CY } };
}

function boxEntry(box: Cluster["box"], fromX: number, fromY: number) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = cx - fromX;
  const dy = cy - fromY;
  const hw = box.w / 2 + 2;
  const hh = box.h / 2 + 2;
  const t = Math.min(
    Math.abs(dx) < 1e-3 ? Infinity : hw / Math.abs(dx),
    Math.abs(dy) < 1e-3 ? Infinity : hh / Math.abs(dy),
  );
  return { x: cx - dx * t, y: cy - dy * t };
}

function edgePath(ax: number, ay: number, bx: number, by: number): string {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const cxp = CX + (mx - CX) * 0.7;
  const cyp = CY + (my - CY) * 0.7;
  return `M ${ax} ${ay} Q ${cxp} ${cyp} ${bx} ${by}`;
}

// Visual descriptor for a node — computed per mode so <Node> stays dumb.
interface ChipSpec { Icon: LucideIcon; bg: string; fg: string; stroke?: string; onClick?: () => void }
interface NodeVis { fill: string; stroke?: string; dashed?: boolean; iconColor: string; chip: ChipSpec | null }

export function FunctionalityMap() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const org = useQuery({ queryKey: ["org-settings"], queryFn: api.admin.orgSettings });
  const rolesQ = useQuery({ queryKey: ["admin-roles"], queryFn: api.admin.roles });
  const [modules, setModules] = useState<Modules>({});
  const [selected, setSelected] = useState<string>(HUB_ID);
  const [view, setView] = useState<string>("setup"); // "setup" | roleId
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => { if (org.data?.modules) setModules(org.data.modules); }, [org.data]);

  const role = view === "setup" ? null : rolesQ.data?.find((r) => r.id === view) ?? null;
  const roleMode = !!role;
  const superuser = role ? hasSuperuser(role.permissions) : false;

  const saveModules = useMutation({
    mutationFn: (next: Modules) =>
      api.admin.saveOrgSettings({ ...(org.data as OrgSettings), modules: next }),
    onSuccess: (_d, next) => {
      qc.setQueryData<OrgSettings>(["org-settings"], (o) => o && ({ ...o, modules: next }));
      setSavedAt(Date.now());
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save"),
  });

  const saveRole = useMutation({
    mutationFn: (v: { roleId: string; perms: string[] }) =>
      api.admin.updateRole(v.roleId, { permissions: v.perms }),
    onSuccess: (updated, v) => {
      qc.setQueryData<AdminRole[]>(["admin-roles"], (rs) =>
        rs?.map((r) => (r.id === v.roleId ? { ...r, permissions: updated.permissions } : r)));
      setSavedAt(Date.now());
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save"),
  });

  const { clusters, hub } = useMemo(layout, []);
  const nodeById = useMemo(() => {
    const m: Record<string, Placed> = { [HUB_ID]: hub };
    clusters.forEach((c) => c.nodes.forEach((n) => { m[n.def.id] = n; }));
    return m;
  }, [clusters, hub]);
  const effective = useMemo(() => computeEffective(modules), [modules]);

  const toggle = (id: string) => {
    const def = MODULE_BY_ID[id];
    if (!def || def.locked) return;
    const next = { ...modules, [id]: !isEnabled(modules, id) };
    setModules(next);
    saveModules.mutate(next);
  };
  const setAccess = (id: string, level: Access) => {
    if (!role || superuser) return;
    saveRole.mutate({ roleId: role.id, perms: withAccess(role.permissions, id, level) });
  };
  const cycleAccess = (id: string) => {
    if (!role || superuser || !PERM_MODULE[id]) return;
    const order = accessOrder(id);
    const cur = accessOf(role.permissions, id) ?? "none";
    setAccess(id, order[(order.indexOf(cur) + 1) % order.length]);
  };
  const resetAll = () => { const next: Modules = {}; setModules(next); saveModules.mutate(next); };

  const sel = MODULE_BY_ID[selected];
  const saving = saveModules.isPending || saveRole.isPending;

  // Per-node visual, mode-aware.
  const visOf = (id: string): NodeVis => {
    const def = MODULE_BY_ID[id];
    const color = GROUP_BY_ID[def.group].color;
    const orgOff = !effective[id];

    if (!roleMode) {
      if (def.locked) return { fill: color, iconColor: "#fff", chip: { Icon: Lock, bg: "var(--background)", fg: "var(--muted-foreground)", stroke: "var(--border)" } };
      const on = isEnabled(modules, id) && !orgOff;
      return on
        ? { fill: color, iconColor: "#fff", chip: { Icon: Check, bg: "#059669", fg: "#fff", onClick: () => toggle(id) } }
        : { fill: "var(--muted)", dashed: true, stroke: "var(--border)", iconColor: "var(--muted-foreground)", chip: { Icon: X, bg: "var(--muted-foreground)", fg: "#fff", onClick: () => toggle(id) } };
    }

    // Role mode
    if (orgOff) return { fill: "var(--muted)", dashed: true, stroke: "var(--border)", iconColor: "var(--muted-foreground)", chip: { Icon: Ban, bg: "var(--background)", fg: "var(--muted-foreground)", stroke: "var(--border)" } };
    const a = role ? accessOf(role.permissions, id) : null;
    const effA: Access | null = superuser ? "write" : a;
    const editable = !superuser && !!PERM_MODULE[id];
    const click = editable ? () => cycleAccess(id) : undefined;
    if (effA === null) return { fill: "var(--card)", stroke: color, dashed: true, iconColor: color, chip: { Icon: Minus, bg: "var(--background)", fg: "var(--muted-foreground)", stroke: "var(--border)" } };
    if (effA === "write") return { fill: color, iconColor: "#fff", chip: { Icon: PenLine, bg: color, fg: "#fff", onClick: click } };
    if (effA === "read") return { fill: "var(--card)", stroke: color, iconColor: color, chip: { Icon: Eye, bg: "var(--card)", fg: color, stroke: color, onClick: click } };
    return { fill: "var(--muted)", dashed: true, stroke: "var(--border)", iconColor: "var(--muted-foreground)", chip: { Icon: X, bg: "var(--muted-foreground)", fg: "#fff", onClick: click } };
  };

  const depEdges = MODULES.flatMap((m) =>
    m.deps.filter((d) => d !== HUB_ID).map((d) => ({ from: m.id, to: d })),
  );

  const enabledCount = MODULES.filter((m) => !m.locked && isEnabled(modules, m.id)).length;
  const toggleableCount = MODULES.filter((m) => !m.locked).length;
  const roleAreaCount = role ? MODULES.filter((m) => PERM_MODULE[m.id] && (superuser || accessOf(role.permissions, m.id) !== "none")).length : 0;

  return (
    <Layout>
    <div className="space-y-4" data-fnmap>
      <PrintStyles />

      <div className="flex flex-wrap items-center justify-between gap-3" data-print-hide>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Functionality Map</h1>
          <p className="text-sm text-muted-foreground">
            {roleMode
              ? "What this role can reach. Click a module to cycle its access — none, read, or write."
              : "How Chonk fits together — and what's switched on for your setup. Toggling a module only hides it; your data is never touched."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={view} onValueChange={(v) => { setView(v); setSelected(HUB_ID); }}>
            <SelectTrigger className="h-9 w-[210px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="setup">Setup — everyone</SelectItem>
              {(rolesQ.data ?? []).map((r) => (
                <SelectItem key={r.id} value={r.id}>Role: {r.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {savedAt ? "Saved" : roleMode ? `${roleAreaCount} areas` : `${enabledCount}/${toggleableCount} on`}
          </span>
          {!roleMode && (
            <Button variant="outline" size="sm" onClick={resetAll} disabled={saving}>
              <RotateCcw className="h-4 w-4" /> Enable all
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
      </div>

      {roleMode && superuser && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800" data-print-hide>
          <Lock className="h-4 w-4" /> <span><strong>{role!.name}</strong> is a superuser (<code>*</code>) — full access to everything. Edit this on its role page.</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden" data-print-area>
          <CardContent className="p-0">
            <div className="hidden px-5 pt-5 print:block">
              <h2 className="text-xl font-semibold">Chonk — {roleMode ? `Access · ${role!.name}` : "Functionality Map"}</h2>
            </div>
            <svg viewBox={`0 0 ${VB_W} ${VB_H}`} className="h-auto w-full select-none" role="img"
              aria-label="Functionality map of the Chonk CRM">
              <defs>
                <filter id="clusterShadow" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="2" stdDeviation="6" floodColor="#0f172a" floodOpacity="0.07" />
                </filter>
              </defs>

              <g>
                {clusters.map((c) => {
                  const e = boxEntry(c.box, hub.x, hub.y);
                  return <line key={`trunk-${c.g.id}`} x1={hub.x} y1={hub.y} x2={e.x} y2={e.y}
                    className="stroke-muted-foreground/25" strokeWidth={2} />;
                })}
              </g>

              <g>
                {clusters.map((c) => (
                  <g key={`hull-${c.g.id}`}>
                    <rect x={c.box.x} y={c.box.y} width={c.box.w} height={c.box.h} rx={18}
                      fill="var(--card)" stroke={c.g.color} strokeOpacity={0.45} strokeWidth={1.5}
                      filter="url(#clusterShadow)" />
                    <rect x={c.box.x} y={c.box.y} width={c.box.w} height={c.box.h} rx={18}
                      fill={c.g.color} fillOpacity={0.06} />
                    <text x={c.box.x + 14} y={c.box.y + 20} className="text-[13px] font-semibold uppercase tracking-wide"
                      fill={c.g.color} fillOpacity={0.9}>{c.g.label}</text>
                  </g>
                ))}
              </g>

              <g>
                {depEdges.map(({ from, to }) => {
                  const a = nodeById[from]; const b = nodeById[to];
                  if (!a || !b) return null;
                  const dim = !effective[from] || !effective[to];
                  const color = GROUP_BY_ID[MODULE_BY_ID[from].group].color;
                  return <path key={`${from}-${to}`} d={edgePath(a.x, a.y, b.x, b.y)} fill="none"
                    stroke={dim ? "var(--muted-foreground)" : color}
                    strokeOpacity={dim ? 0.2 : 0.55}
                    strokeWidth={2} strokeDasharray={dim ? "4 5" : undefined} />;
                })}
              </g>

              <HubNode p={hub} selected={selected === HUB_ID} onSelect={() => setSelected(HUB_ID)} />

              {clusters.flatMap((c) => c.nodes).map((n) => (
                <Node key={n.def.id} p={n} vis={visOf(n.def.id)} selected={selected === n.def.id}
                  onSelect={() => setSelected(n.def.id)} />
              ))}
            </svg>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-5 py-3 text-xs">
              {roleMode ? (
                <>
                  <LegendDot swatch="solid" label="Write" />
                  <LegendDot swatch="outline" label="Read" />
                  <LegendDot swatch="muted" label="No access" />
                  <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
                    <Ban className="h-3.5 w-3.5" /> module turned off in Setup
                  </span>
                </>
              ) : (
                <>
                  {GROUPS.filter((g) => g.id !== "core").map((g) => (
                    <span key={g.id} className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} /> {g.label}
                    </span>
                  ))}
                  <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
                    <CircleSlash className="h-3.5 w-3.5" /> dashed = disabled / blocked by a dependency
                  </span>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <div data-print-hide>
          {sel && (roleMode
            ? <RolePanel def={sel} role={role!} superuser={superuser} orgOff={!effective[sel.id]}
                onSet={(lvl) => setAccess(sel.id, lvl)} onOpen={() => navigate(sel.routes[0])} saving={saving} />
            : <DetailPanel def={sel} modules={modules} effective={effective}
                onToggle={() => toggle(sel.id)} onOpen={() => navigate(sel.routes[0])} saving={saving} />)}
        </div>
      </div>
    </div>
    </Layout>
  );
}

// ---- SVG nodes --------------------------------------------------------------

function LegendDot({ swatch, label }: { swatch: "solid" | "outline" | "muted"; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <span className={cn("h-2.5 w-2.5 rounded-full border",
        swatch === "solid" && "border-foreground bg-foreground",
        swatch === "outline" && "border-foreground",
        swatch === "muted" && "border-muted-foreground bg-muted")} /> {label}
    </span>
  );
}

function HubNode({ p, selected, onSelect }: { p: Placed; selected: boolean; onSelect: () => void }) {
  const color = GROUP_BY_ID.core.color;
  const Icon = p.def.icon;
  return (
    <g transform={`translate(${p.x} ${p.y})`} onClick={onSelect} className="cursor-pointer">
      {selected && <circle r={HUB_R + 7} fill="none" stroke={color} strokeWidth={2} opacity={0.5} />}
      <circle r={HUB_R} fill={color} />
      <Icon x={-16} y={-21} width={32} height={32} className="text-white" />
      <text y={17} textAnchor="middle" className="fill-white text-[12px] font-semibold">Core</text>
      <text y={HUB_R + 19} textAnchor="middle" className="fill-foreground text-[13px] font-semibold">
        {p.def.title}
      </text>
    </g>
  );
}

function Chip({ spec }: { spec: ChipSpec }) {
  const { Icon, bg, fg, stroke, onClick } = spec;
  return (
    <g transform={`translate(${NODE_R - 6} ${-NODE_R + 6})`}
      onClick={onClick ? (e) => { e.stopPropagation(); onClick(); } : undefined}
      className={onClick ? "cursor-pointer" : undefined}>
      <circle r={10} fill={bg} stroke={stroke ?? "var(--card)"} strokeWidth={2} />
      <Icon x={-6} y={-6} width={12} height={12} style={{ color: fg }} />
    </g>
  );
}

function Node({ p, vis, selected, onSelect }: {
  p: Placed; vis: NodeVis; selected: boolean; onSelect: () => void;
}) {
  const color = GROUP_BY_ID[p.def.group].color;
  const Icon = p.def.icon;
  return (
    <g transform={`translate(${p.x} ${p.y})`} className="cursor-pointer">
      {selected && <circle r={NODE_R + 6} fill="none" stroke={color} strokeWidth={2} opacity={0.55} />}
      <circle r={NODE_R} fill={vis.fill} stroke={vis.stroke} strokeWidth={vis.stroke ? 1.6 : 0}
        strokeDasharray={vis.dashed ? "3 3" : undefined} onClick={onSelect} />
      <Icon x={-12} y={-12} width={24} height={24} style={{ color: vis.iconColor }} onClick={onSelect} />
      {vis.chip && <Chip spec={vis.chip} />}
      <text y={NODE_R + 15} textAnchor="middle"
        className="text-[12.5px] font-medium" fill={vis.fill === "var(--muted)" ? "var(--muted-foreground)" : "var(--foreground)"}
        onClick={onSelect}>
        {p.def.title}
      </text>
    </g>
  );
}

// ---- Detail panels ----------------------------------------------------------

function PanelHead({ def }: { def: ModuleDef }) {
  const group = GROUP_BY_ID[def.group];
  const Icon = def.icon;
  return (
    <CardHeader className="pb-3">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg" style={{ background: group.color }}>
          <Icon className="h-5 w-5 text-white" />
        </span>
        <div>
          <CardTitle className="text-base">{def.title}</CardTitle>
          <CardDescription className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: group.color }} /> {group.label}
          </CardDescription>
        </div>
      </div>
    </CardHeader>
  );
}

function DetailPanel({ def, modules, effective, onToggle, onOpen, saving }: {
  def: ModuleDef; modules: Modules; effective: Record<string, boolean>;
  onToggle: () => void; onOpen: () => void; saving: boolean;
}) {
  const on = isEnabled(modules, def.id);
  const blocked = on && !effective[def.id];
  const dependents = MODULES.filter((m) => m.deps.includes(def.id));
  const blockingDeps = def.deps.filter((d) => !effective[d]).map((d) => MODULE_BY_ID[d]?.title ?? d);

  return (
    <Card className="sticky top-20">
      <PanelHead def={def} />
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{def.blurb}</p>

        {def.locked ? (
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <Lock className="h-4 w-4 text-muted-foreground" />
            <span>Core module — always on.</span>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-md border px-3 py-2">
            <div className="text-sm">
              <div className="font-medium">{on ? "Enabled" : "Disabled"}</div>
              {blocked && <div className="text-xs text-amber-600">Blocked by: {blockingDeps.join(", ")}</div>}
            </div>
            <Button size="sm" variant={on ? "outline" : "default"} onClick={onToggle} disabled={saving}>
              {on ? <><X className="h-4 w-4" /> Disable</> : <><Check className="h-4 w-4" /> Enable</>}
            </Button>
          </div>
        )}

        {def.deps.filter((d) => d !== HUB_ID).length > 0 && (
          <DepList label="Builds on" ids={def.deps} />
        )}
        {dependents.length > 0 && (
          <DepList label="Turning this off also hides" ids={dependents.map((m) => m.id)} />
        )}

        <OpenLink def={def} onOpen={onOpen} />
      </CardContent>
    </Card>
  );
}

function RolePanel({ def, role, superuser, orgOff, onSet, onOpen, saving }: {
  def: ModuleDef; role: AdminRole; superuser: boolean; orgOff: boolean;
  onSet: (level: Access) => void; onOpen: () => void; saving: boolean;
}) {
  const pm = PERM_MODULE[def.id];
  const current: Access | null = superuser ? "write" : def.id === HUB_ID ? accessOf(role.permissions, def.id) : accessOf(role.permissions, def.id);
  const shared = sharesPermWith(def.id);
  const levels = accessOrder(def.id);

  return (
    <Card className="sticky top-20">
      <PanelHead def={def} />
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{def.blurb}</p>

        <div className="rounded-md border px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">{role.name}</span>
            {orgOff && <Badge variant="secondary" className="font-normal">Off in Setup</Badge>}
          </div>
          {!pm ? (
            <p className="text-xs text-muted-foreground">No dedicated permission — visible to all staff.</p>
          ) : superuser ? (
            <p className="text-xs text-muted-foreground">Superuser role — full access to everything.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {levels.map((lvl) => (
                <button key={lvl} disabled={saving || orgOff} onClick={() => onSet(lvl)}
                  className={cn("rounded-md border px-2 py-1.5 text-xs font-medium capitalize transition-colors disabled:opacity-50",
                    current === lvl ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                  {lvl === "none" ? "No access" : lvl}
                </button>
              ))}
            </div>
          )}
          {pm && !superuser && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Permission <code className="rounded bg-muted px-1">{pm}</code>
              {shared.length > 0 && <> — shared with {shared.map((m) => m.title).join(", ")}</>}
            </p>
          )}
          {orgOff && <p className="mt-2 text-[11px] text-amber-600">This module is turned off for everyone in Setup, so no role can reach it.</p>}
        </div>

        <OpenLink def={def} onOpen={onOpen} />
      </CardContent>
    </Card>
  );
}

function DepList({ label, ids }: { label: string; ids: string[] }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {ids.map((d) => (
          <Badge key={d} variant="secondary" className="font-normal">{MODULE_BY_ID[d]?.title ?? d}</Badge>
        ))}
      </div>
    </div>
  );
}

function OpenLink({ def, onOpen }: { def: ModuleDef; onOpen: () => void }) {
  if (def.locked || def.id === HUB_ID) return null;
  return (
    <Button variant="ghost" size="sm" className="w-full justify-start px-0 text-muted-foreground" onClick={onOpen}>
      <ArrowUpRight className="h-4 w-4" /> Open {def.title}
    </Button>
  );
}

// ---- Print stylesheet -------------------------------------------------------
function PrintStyles() {
  return (
    <style>{`
      @media print {
        aside, header { display: none !important; }
        main { padding: 0 !important; max-width: none !important; }
        [data-print-hide] { display: none !important; }
        [data-fnmap] .lg\\:grid-cols-\\[1fr_320px\\] { display: block !important; }
        [data-print-area] { break-inside: avoid; border: none !important; box-shadow: none !important; }
      }
    `}</style>
  );
}
