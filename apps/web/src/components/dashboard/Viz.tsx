import { AreaMini, BarMini, LineMini, Donut } from "@/components/charts";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

export type VizKind = "bar" | "area" | "line" | "donut" | "table";
export type Row = { name: string; value: number };

const ONE_SERIES = [{ key: "value" }];

export function Viz({ kind, data, fmt, height = 190, colorOffset = 0 }: {
  kind: VizKind; data: Row[]; fmt?: (v: number) => string; height?: number; colorOffset?: number;
}) {
  if (!data.length) return <p className="py-8 text-center text-sm text-muted-foreground">No data yet.</p>;
  switch (kind) {
    case "area":
      return <AreaMini data={data} xKey="name" yKey="value" height={height} fmt={fmt} />;
    case "line":
      return <LineMini data={data} xKey="name" series={ONE_SERIES} height={height} fmt={fmt} />;
    case "donut":
      return <Donut data={data} height={height} fmt={fmt} legend={false} />;
    case "table":
      return (
        <div className="max-h-full overflow-y-auto">
          <Table>
            <TableBody>
              {data.map((d, i) => (
                <TableRow key={i}>
                  <TableCell className="max-w-0 truncate py-1.5">{d.name}</TableCell>
                  <TableCell className="whitespace-nowrap py-1.5 text-right font-medium">{fmt ? fmt(d.value) : d.value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    default:
      return <BarMini data={data} xKey="name" yKey="value" horizontal height={height} fmt={fmt} colorOffset={colorOffset} />;
  }
}
