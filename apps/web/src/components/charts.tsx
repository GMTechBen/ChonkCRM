import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RTooltip, PieChart, Pie, Cell, Legend,
} from "recharts";

export const CHART = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const tt = { contentStyle: { borderRadius: 8, border: "1px solid var(--border)", fontSize: 12, background: "var(--popover)", color: "var(--popover-foreground)" } };

export function AreaMini({ data, xKey, yKey, height = 200, fmt }: {
  data: Record<string, unknown>[]; xKey: string; yKey: string; height?: number; fmt?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 4 }}>
        <defs>
          <linearGradient id={`g-${yKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
            <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey={xKey} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
        <YAxis tickFormatter={fmt ? (v) => fmt(v) : undefined} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" width={44} />
        <RTooltip formatter={fmt ? (v: number) => fmt(v) : undefined} {...tt} />
        <Area type="monotone" dataKey={yKey} stroke="var(--chart-1)" strokeWidth={2} fill={`url(#g-${yKey})`} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarMini({ data, xKey, yKey, height = 200, horizontal, fmt, colorOffset = 0 }: {
  data: Record<string, unknown>[]; xKey: string; yKey: string; height?: number; horizontal?: boolean; fmt?: (v: number) => string; colorOffset?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: 8, right: 8, top: 4 }}>
        {horizontal ? (
          <>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey={xKey} width={100} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
          </>
        ) : (
          <>
            <XAxis dataKey={xKey} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
            <YAxis tickFormatter={fmt ? (v) => fmt(v) : undefined} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" width={40} />
          </>
        )}
        <RTooltip formatter={fmt ? (v: number) => fmt(v) : undefined} {...tt} />
        <Bar dataKey={yKey} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}>
          {data.map((_, i) => <Cell key={i} fill={CHART[(i + colorOffset) % CHART.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, height = 200, fmt }: {
  data: { name: string; value: number }[]; height?: number; fmt?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={2}>
          {data.map((_, i) => <Cell key={i} fill={CHART[i % CHART.length]} />)}
        </Pie>
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <RTooltip formatter={fmt ? (v: number) => fmt(v) : undefined} {...tt} />
      </PieChart>
    </ResponsiveContainer>
  );
}
