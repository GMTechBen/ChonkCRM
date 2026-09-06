import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip as RTooltip, PieChart, Pie, Cell, ScatterChart, Scatter, ReferenceLine, LabelList,
} from "recharts";

// Restrained, modern palette (blue-led, like Attio/Virtuous). chart-1 is the
// default single-series accent; the rest are for categorical breakdowns.
export const CHART = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

const AXIS = { tickLine: false, axisLine: false, fontSize: 11, stroke: "var(--muted-foreground)" } as const;
const GRID = { strokeDasharray: "3 3", stroke: "var(--border)", vertical: false } as const;
const tt = {
  contentStyle: { borderRadius: 10, border: "1px solid var(--border)", fontSize: 12, background: "var(--popover)", color: "var(--popover-foreground)", boxShadow: "0 4px 16px rgb(0 0 0 / 0.08)", padding: "6px 10px" },
  labelStyle: { fontWeight: 600, marginBottom: 2 },
  itemStyle: { padding: 0 },
} as const;
const cursorFill = { fill: "var(--accent)", opacity: 0.5 } as const;

// ---------------------------------------------------------------------------
// Area — smooth gradient trend (single series)
// ---------------------------------------------------------------------------
export function AreaMini({ data, xKey, yKey, height = 200, fmt, color = "var(--chart-1)" }: {
  data: Record<string, unknown>[]; xKey: string; yKey: string; height?: number; fmt?: (v: number) => string; color?: string;
}) {
  const gid = `area-${yKey}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 6, bottom: 0 }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.28} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID} />
        <XAxis dataKey={xKey} {...AXIS} />
        <YAxis tickFormatter={fmt} {...AXIS} width={46} />
        <RTooltip formatter={fmt ? (v: number) => [fmt(v), ""] : undefined} cursor={{ stroke: "var(--border)" }} {...tt} />
        <Area type="monotone" dataKey={yKey} stroke={color} strokeWidth={2} fill={`url(#${gid})`}
          dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------------
// Line — clean multi- or single-series line chart
// ---------------------------------------------------------------------------
export function LineMini({ data, xKey, series, height = 200, fmt }: {
  data: Record<string, unknown>[]; xKey: string; series: { key: string; label?: string }[]; height?: number; fmt?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ left: 4, right: 8, top: 6, bottom: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey={xKey} {...AXIS} />
        <YAxis tickFormatter={fmt} {...AXIS} width={46} />
        <RTooltip formatter={fmt ? (v: number) => fmt(v) : undefined} cursor={{ stroke: "var(--border)" }} {...tt} />
        {series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label ?? s.key}
            stroke={CHART[i % CHART.length]} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------------
// Bar — single-accent by default; opt into categorical multi-color
// ---------------------------------------------------------------------------
export function BarMini({ data, xKey, yKey, height = 200, horizontal, fmt, categorical, colorOffset = 0 }: {
  data: Record<string, unknown>[]; xKey: string; yKey: string; height?: number; horizontal?: boolean; fmt?: (v: number) => string; categorical?: boolean; colorOffset?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: 8, right: 12, top: 4, bottom: 0 }}>
        {horizontal ? (
          <>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey={xKey} width={104} {...AXIS} />
          </>
        ) : (
          <>
            <XAxis dataKey={xKey} {...AXIS} />
            <YAxis tickFormatter={fmt} {...AXIS} width={42} />
          </>
        )}
        <RTooltip formatter={fmt ? (v: number) => [fmt(v), ""] : undefined} cursor={cursorFill} {...tt} />
        <Bar dataKey={yKey} radius={horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0]} maxBarSize={horizontal ? 22 : 48} fill="var(--chart-1)">
          {categorical && data.map((_, i) => <Cell key={i} fill={CHART[(i + colorOffset) % CHART.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------------
// Donut — thin ring with a center total
// ---------------------------------------------------------------------------
export function Donut({ data, height = 200, fmt, centerLabel, legend = true }: {
  data: { name: string; value: number }[]; height?: number; fmt?: (v: number) => string; centerLabel?: string; legend?: boolean;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div>
      <div className="relative" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="62%" outerRadius="88%" paddingAngle={2} stroke="var(--card)" strokeWidth={2}>
              {data.map((_, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}
            </Pie>
            <RTooltip formatter={fmt ? (v: number) => [fmt(v), ""] : undefined} {...tt} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-semibold tabular-nums">{fmt ? fmt(total) : total.toLocaleString()}</span>
          <span className="text-[11px] text-muted-foreground">{centerLabel ?? "Total"}</span>
        </div>
      </div>
      {legend && <ChartLegend data={data} fmt={fmt} />}
    </div>
  );
}

// Compact legend for donut/category charts (color dot + label + value).
export function ChartLegend({ data, fmt }: { data: { name: string; value: number }[]; fmt?: (v: number) => string }) {
  return (
    <ul className="mt-2 space-y-1 text-xs">
      {data.map((d, i) => (
        <li key={d.name} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CHART[i % CHART.length] }} />
          <span className="flex-1 truncate capitalize text-muted-foreground">{d.name}</span>
          <span className="font-medium tabular-nums">{fmt ? fmt(d.value) : d.value.toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Scatter — quadrant plot with average reference lines + point labels
// ---------------------------------------------------------------------------
export function ScatterMini({ data, xKey, yKey, nameKey, height = 300, xFmt, yFmt, xLabel, yLabel }: {
  data: Record<string, unknown>[]; xKey: string; yKey: string; nameKey: string; height?: number;
  xFmt?: (v: number) => string; yFmt?: (v: number) => string; xLabel?: string; yLabel?: string;
}) {
  const xs = data.map((d) => Number(d[xKey]));
  const ys = data.map((d) => Number(d[yKey]));
  const avgX = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const avgY = ys.reduce((a, b) => a + b, 0) / (ys.length || 1);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ left: 8, right: 24, top: 12, bottom: 20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis type="number" dataKey={xKey} name={xLabel} tickFormatter={xFmt} {...AXIS}
          label={xLabel ? { value: xLabel, position: "insideBottom", offset: -12, fontSize: 11, fill: "var(--muted-foreground)" } : undefined} />
        <YAxis type="number" dataKey={yKey} name={yLabel} tickFormatter={yFmt} width={46} {...AXIS}
          label={yLabel ? { value: yLabel, angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--muted-foreground)" } : undefined} />
        <ReferenceLine x={avgX} stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeOpacity={0.6} />
        <ReferenceLine y={avgY} stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeOpacity={0.6} />
        <RTooltip
          cursor={{ strokeDasharray: "3 3" }}
          content={({ payload }) => {
            if (!payload?.length) return null;
            const p = payload[0].payload as Record<string, unknown>;
            return (
              <div style={tt.contentStyle}>
                <div style={tt.labelStyle}>{String(p[nameKey])}</div>
                <div>{xLabel ?? xKey}: {xFmt ? xFmt(Number(p[xKey])) : String(p[xKey])}</div>
                <div>{yLabel ?? yKey}: {yFmt ? yFmt(Number(p[yKey])) : String(p[yKey])}</div>
              </div>
            );
          }}
        />
        <Scatter data={data} fill="var(--chart-1)">
          {data.map((_, i) => <Cell key={i} fill="var(--chart-1)" fillOpacity={0.85} />)}
          <LabelList dataKey={nameKey} position="top" style={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}

// Tiny inline sparkline for KPI tiles.
export function Sparkline({ data, yKey, height = 36, color = "var(--chart-1)" }: {
  data: Record<string, unknown>[]; yKey: string; height?: number; color?: string;
}) {
  const gid = `spark-${yKey}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 0, right: 0, top: 2, bottom: 0 }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.25} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey={yKey} stroke={color} strokeWidth={1.5} fill={`url(#${gid})`} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
